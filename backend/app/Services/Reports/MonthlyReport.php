<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\LookupModel;
use App\Models\Major;
use App\Models\Shift;
use App\Models\StudentSnapshot;
use Carbon\CarbonImmutable;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Monthly student report, built from the saved monthly snapshots (MonthlySnapshotTaker).
 *
 * - months: each saved month in the range with every figure, and the change from the month before it.
 * - campuses: the same figures per campus.
 * - compare: any two saved months side by side, per campus, plus who joined, left or changed campus.
 *
 * Every figure follows the filters (campus, faculty, major, shift, batch, degree type, year level) and
 * the signed-in user's campuses.
 */
class MonthlyReport
{
    /**
     * Report figures, in display order: key => [English, Khmer, how it is counted, group].
     * Two groups: "active" (Active total, then its parts) and "drop" (Drop out total, then its parts).
     * The first figure of a group is its total; the ones after it are parts of that total.
     */
    public const METRICS = [
        'total' => ['Total students', 'និស្សិតសរុប', 'Every Bachelor and Associate registration in the main list that month.', null],
        'active' => ['Active (total)', 'និស្សិតកំពុងសិក្សាសរុប', 'Studying: semester status Active, Re-enrolled, Campus Move In, Unpaid or Transferred. The figures below it are parts of it. A blank "PAID From ACC" is still Active.', 'active'],
        're_enrolled' => ['Re-enrolled', 'ចុះឈ្មោះឡើងវិញ', 'Semester status Re-enrolled (part of Active).', 'active'],
        'transfer' => ['Transferred in', 'ផ្ទេរចូលពីសាលាផ្សេង', 'Semester status Transferred, or active students with transfer details: came from another school (part of Active).', 'active'],
        'unpaid' => ['Unpaid', 'មិនទាន់បង់ប្រាក់', 'Semester status Unpaid (part of Active).', 'active'],
        'paid' => ['Paid', 'បានបង់ប្រាក់', 'Active students whose semester status is not Unpaid (Paid + Unpaid = Active).', 'active'],
        'campus_move_in' => ['Campus move in', 'ផ្ទេរចូលសាខា', 'Semester status Campus Move In (part of Active).', 'active'],
        'drop' => ['Drop out (total)', 'និស្សិតឈប់សិក្សាសរុប', 'Not studying any more: Campus moved out + Dropped out + Deferred, the three figures below it.', 'drop'],
        'campus_move_out' => ['Campus moved out', 'ផ្ទេរចេញសាខា', 'Semester status Campus Move Out (part of Drop out).', 'drop'],
        'dropout' => ['Dropped out', 'បោះបង់ការសិក្សា', 'Semester status Dropout only (part of Drop out).', 'drop'],
        'deferred' => ['Deferred', 'ពន្យារការសិក្សា', 'Semester status Deferred (part of Drop out).', 'drop'],
        'other' => ['No status / other', 'គ្មានស្ថានភាព / ផ្សេងៗ', 'Neither Active nor Drop out: no semester record yet, or another status (Retake Subject, Add Subject, Graduated, Other). Total = Active + Drop out + this.', null],
        'absent' => ['Absence', 'អវត្តមាន', '"Absent" is filled in.', null],
    ];

    /** The figure that is the total of each group. */
    public const GROUP_TOTALS = ['active' => 'active', 'drop' => 'drop'];

    /** Filters that match a snapshot column of the same name. */
    public const FILTERS = ['campus_id', 'faculty_id', 'major_id', 'shift_id', 'batch_id', 'degree_type_id', 'year_level', 'semester'];

    /**
     * @param  array<string, mixed>  $filters  FILTERS plus from / to / base / target ("YYYY-MM")
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private array $filters, private ?array $campusIds) {}

    public function toArray(): array
    {
        $all = StudentSnapshot::query()->with('takenBy:id,name')->orderBy('month')->get();
        $inRange = $this->range($all);
        $snapshotIds = $inRange->pluck('id')->all();

        // snapshot id => campus id => metric => count
        $counts = $this->counts($snapshotIds);
        $totals = $this->totals($snapshotIds);
        $femaleCounts = $this->counts($snapshotIds, 'female');
        $femaleTotals = $this->totals($snapshotIds, 'female');
        $campusNames = $this->names(Campus::class, $counts->flatMap(fn ($c) => array_keys($c))->unique()->all());

        $excluded = $this->excludedByDegree($all->pluck('id')->all());

        $months = [];
        $previous = null;
        foreach ($inRange as $snapshot) {
            $values = $this->complete($totals[$snapshot->id] ?? []);
            $months[] = [
                'month' => $snapshot->month,
                'label' => self::label($snapshot->month),
                'values' => $values,
                'female' => $this->complete($femaleTotals[$snapshot->id] ?? []),
                'change' => $previous ? $this->diff($values, $previous) : null,
                'excluded' => $excluded[$snapshot->id] ?? [],
            ];
            $previous = $values;
        }

        $campuses = collect($campusNames)->map(fn (string $name, int $id) => [
            'id' => $id,
            'label' => $name,
            'months' => $inRange->mapWithKeys(fn ($s) => [$s->month => $this->complete($counts[$s->id][$id] ?? [])])->all(),
            'female_months' => $inRange->mapWithKeys(fn ($s) => [$s->month => $this->complete($femaleCounts[$s->id][$id] ?? [])])->all(),
        ])->values()->all();

        return [
            'generated_at' => now()->toIso8601String(),
            'metrics' => self::metricList(),
            'snapshots' => $all->reverse()->map(fn (StudentSnapshot $s) => [
                'id' => $s->id,
                'month' => $s->month,
                'label' => self::label($s->month),
                'row_count' => $s->row_count,
                'note' => $s->note,
                'taken_at' => $s->taken_at?->toIso8601String(),
                'taken_by' => $s->takenBy?->name,
            ])->values()->all(),
            'months' => $months,
            'campuses' => $campuses,
            'compare' => $this->compare($all),
            // Registrations of each saved month left out because of their degree (Master, Doctoral...).
            'excluded' => $all->mapWithKeys(fn ($s) => [$s->month => $excluded[$s->id] ?? []])->all(),
            'filters' => $this->filterOptions(),
        ];
    }

    /**
     * Registrations each snapshot has in degrees the report leaves out, per degree, with the same filters.
     *
     * @return array<int, list<array{label: string, total: int}>> snapshot id => degrees
     */
    private function excludedByDegree(array $snapshotIds): array
    {
        $ids = self::degreeIds();
        if ($ids === [] || $snapshotIds === []) {
            return [];
        }

        $query = DB::table('student_snapshot_rows')->whereIn('student_snapshot_id', $snapshotIds)
            ->whereNotNull('degree_type_id')->whereNotIn('degree_type_id', $ids);
        foreach (self::FILTERS as $column) {
            if (! empty($this->filters[$column]) && $column !== 'degree_type_id') {
                $query->where($column, $this->filters[$column]);
            }
        }
        if ($this->campusIds !== null) {
            $query->whereIn('campus_id', $this->campusIds);
        }

        MovedOutStudents::once($query, $this->view());

        $names = DegreeType::query()->pluck('name_en', 'id');
        $result = [];
        foreach ($query->select('student_snapshot_id', 'degree_type_id', DB::raw('count(*) as total'))->groupBy('student_snapshot_id', 'degree_type_id')->get() as $row) {
            $result[$row->student_snapshot_id][] = ['label' => $names[$row->degree_type_id] ?? 'Other', 'total' => (int) $row->total];
        }

        return $result;
    }

    /**
     * The figures for the page: label, how each is counted, its group ("active", "drop" or null) and
     * whether it is a part of that group's total.
     *
     * @return list<array{key: string, label: string, label_kh: string, description: string, group: string|null, part: bool}>
     */
    public static function metricList(): array
    {
        return collect(self::METRICS)->map(fn ($m, $key) => [
            'key' => $key, 'label' => $m[0], 'label_kh' => $m[1], 'description' => $m[2],
            'group' => $m[3], 'part' => $m[3] !== null && self::GROUP_TOTALS[$m[3]] !== $key,
        ])->values()->all();
    }

    /** Ids of the degree types the reports include, in column order; empty = every degree. */
    public static function degreeIds(): array
    {
        $codes = (array) config('students.monthly_report.degree_codes', []);
        if ($codes === []) {
            return [];
        }
        $ids = DegreeType::query()->whereIn('code', $codes)->pluck('id', 'code');

        return array_values(array_filter(array_map(fn ($code) => $ids[$code] ?? null, $codes)));
    }

    /** "Dec 2026" */
    public static function label(string $month): string
    {
        return CarbonImmutable::createFromFormat('!Y-m', $month)->format('M Y');
    }

    // ---- Months -----------------------------------------------------------------------------

    /** Saved months between from and to; without a range, the latest 12. */
    private function range(Collection $all): Collection
    {
        $from = $this->filters['from'] ?? null;
        $to = $this->filters['to'] ?? null;

        if (! $from && ! $to) {
            return $all->take(-12)->values();
        }

        return $all->filter(fn ($s) => (! $from || $s->month >= $from) && (! $to || $s->month <= $to))->values();
    }

    /** Rows of the given snapshots, narrowed by the filters and the user's campuses. */
    private function rows(array $snapshotIds): Builder
    {
        $query = DB::table('student_snapshot_rows')->whereIn('student_snapshot_id', $snapshotIds);

        foreach (self::FILTERS as $column) {
            if (! empty($this->filters[$column])) {
                $query->where($column, $this->filters[$column]);
            }
        }
        if ($this->campusIds !== null) {
            $query->whereIn('campus_id', $this->campusIds);
        }
        // Only the degrees the report covers (Bachelor and Associate). Rows without a degree stay in.
        if ($degreeIds = self::degreeIds()) {
            $query->where(fn ($q) => $q->whereIn('degree_type_id', $degreeIds)->orWhereNull('degree_type_id'));
        }

        return $query;
    }

    /** The campuses the report's totals are about; null = every campus. @return list<int>|null */
    private function view(): ?array
    {
        return MovedOutStudents::view($this->filters['campus_id'] ?? null, $this->campusIds);
    }

    /**
     * Each campus on its own, so students it lost to another campus are in it as Move Out. Adding the
     * campuses together would count those students twice: use totals().
     *
     * @return Collection<int, array<int, array<string, int>>> snapshot id => campus id => metric => count
     */
    private function counts(array $snapshotIds, string $of = 'values'): Collection
    {
        $result = [];
        foreach ($this->countRows($snapshotIds, ['campus_id'], 'per_campus') as $row) {
            $result[$row['student_snapshot_id']][(int) $row['campus_id']] = $row[$of];
        }

        return collect($result);
    }

    /** @return array<int, array<string, int>> snapshot id => metric => count, every student once */
    private function totals(array $snapshotIds, string $of = 'values'): array
    {
        return array_column($this->countRows($snapshotIds, []), $of, 'student_snapshot_id');
    }

    /**
     * Every metric for each combination of snapshot and the given columns.
     *
     * @param  list<string>  $groupBy
     * @param  'once'|'per_campus'|'campus_only'  $movedOut  students who left for another campus: counted once in the
     *                                                    whole; counted at every campus; or only the lines "once" leaves out
     * @return list<array{student_snapshot_id: int, values: array<string, int>, female: array<string, int>}> plus one
     *                     key per $groupBy column; female = the female students among the values
     */
    public function countRows(array $snapshotIds, array $groupBy, string $movedOut = 'once'): array
    {
        if ($snapshotIds === []) {
            return [];
        }

        $config = config('students.monthly_report');
        $in = function (array $codes) {
            $codes = array_values($codes) ?: ['__none__'];

            return ['term_status in ('.implode(',', array_fill(0, count($codes), '?')).')', $codes];
        };
        [$isActive, $activeCodes] = $in((array) $config['active']);
        [$isUnpaid, $unpaidCodes] = $in((array) ($config['unpaid'] ?? []));
        [$isTransferred, $transferredCodes] = $in((array) ($config['transferred'] ?? []));

        $query = $this->rows($snapshotIds)
            ->select('student_snapshot_id', 'gender', ...$groupBy)
            ->selectRaw('count(*) as total')
            ->selectRaw("sum(case when {$isActive} then 1 else 0 end) as active", $activeCodes)
            // Unpaid / Paid split Active by the "Unpaid" semester status, not by "PAID From ACC".
            ->selectRaw("sum(case when {$isActive} and not ({$isUnpaid}) then 1 else 0 end) as paid", [...$activeCodes, ...$unpaidCodes])
            ->selectRaw("sum(case when {$isActive} and {$isUnpaid} then 1 else 0 end) as unpaid", [...$activeCodes, ...$unpaidCodes])
            // Transferred in: the "Transferred" semester status or a transfer record on the student.
            ->selectRaw("sum(case when {$isActive} and (is_transfer = 1 or {$isTransferred}) then 1 else 0 end) as transfer", [...$activeCodes, ...$transferredCodes])
            ->selectRaw('sum(case when is_absent = 1 then 1 else 0 end) as absent');

        if ($movedOut === 'once') {
            MovedOutStudents::once($query, $this->view());
        } elseif ($movedOut === 'campus_only') {
            $query->whereNotNull('moved_to_campus_id')
                ->when($this->view() !== null, fn ($q) => $q->whereIn('moved_to_campus_id', $this->view()));
        }

        [$isDrop, $dropCodes] = $in((array) $config['drop']);
        $query->selectRaw("sum(case when {$isDrop} then 1 else 0 end) as drop_total", $dropCodes);

        foreach ($config['term_statuses'] as $metric => $codes) {
            [$sql, $bindings] = $in((array) $codes);
            $query->selectRaw("sum(case when {$sql} then 1 else 0 end) as {$metric}", $bindings);
        }

        $result = [];
        // Counted per gender and added up, so the female figures come from exactly the same rules.
        foreach ($query->groupBy('student_snapshot_id', 'gender', ...$groupBy)->get() as $row) {
            $item = ['student_snapshot_id' => (int) $row->student_snapshot_id];
            foreach ($groupBy as $column) {
                $item[$column] = $row->{$column} === null ? null : (int) $row->{$column};
            }
            $values = [];
            foreach (array_keys(self::METRICS) as $metric) {
                $values[$metric] = (int) ($row->{$metric === 'drop' ? 'drop_total' : $metric} ?? 0);
            }
            $values['other'] = $values['total'] - $values['active'] - $values['drop'];
            $key = implode('|', $item);
            $none = array_fill_keys(array_keys($values), 0);
            $result[$key] ??= $item + ['values' => $none, 'female' => $none];
            foreach ($values as $metric => $n) {
                $result[$key]['values'][$metric] += $n;
                $result[$key]['female'][$metric] += $row->gender === 'F' ? $n : 0;
            }
        }

        return array_values($result);
    }

    /** Every metric, 0 where missing. */
    private function complete(array $values): array
    {
        return array_map(fn ($metric) => (int) ($values[$metric] ?? 0), array_combine(array_keys(self::METRICS), array_keys(self::METRICS)));
    }

    private function diff(array $now, array $before): array
    {
        return array_map(fn ($metric) => $now[$metric] - $before[$metric], array_combine(array_keys($now), array_keys($now)));
    }

    // ---- Compare two months -----------------------------------------------------------------

    /**
     * Two saved months side by side. Defaults: target = the latest month in the range, base = the month
     * saved before it.
     */
    private function compare(Collection $all): ?array
    {
        $byMonth = $all->keyBy('month');
        $inRange = $this->range($all);

        $target = $byMonth[$this->filters['target'] ?? ''] ?? $inRange->last() ?? $all->last();
        if (! $target) {
            return null;
        }
        $base = $byMonth[$this->filters['base'] ?? ''] ?? $all->filter(fn ($s) => $s->month < $target->month)->last();
        if (! $base || $base->id === $target->id) {
            return ['base' => null, 'target' => $target->month, 'target_label' => self::label($target->month), 'grid' => $this->grid([$target])];
        }

        $counts = $this->counts([$base->id, $target->id]);
        $totals = $this->totals([$base->id, $target->id]);
        $femaleCounts = $this->counts([$base->id, $target->id], 'female');
        $femaleTotals = $this->totals([$base->id, $target->id], 'female');
        $campusIds = $counts->flatMap(fn ($c) => array_keys($c))->unique()->all();

        return [
            'base' => $base->month,
            'base_label' => self::label($base->month),
            'target' => $target->month,
            'target_label' => self::label($target->month),
            'base_values' => $this->complete($totals[$base->id] ?? []),
            'target_values' => $this->complete($totals[$target->id] ?? []),
            'base_female' => $this->complete($femaleTotals[$base->id] ?? []),
            'target_female' => $this->complete($femaleTotals[$target->id] ?? []),
            'campuses' => collect($this->names(Campus::class, $campusIds))->map(fn (string $name, int $id) => [
                'id' => $id,
                'label' => $name,
                'base' => $this->complete($counts[$base->id][$id] ?? []),
                'target' => $this->complete($counts[$target->id][$id] ?? []),
                'base_female' => $this->complete($femaleCounts[$base->id][$id] ?? []),
                'target_female' => $this->complete($femaleCounts[$target->id][$id] ?? []),
            ])->values()->all(),
            'movement' => $this->movement($base->id, $target->id),
            'grid' => $this->grid([$base, $target]),
        ];
    }

    /**
     * Campus × batch × shift counts of the given months: the registration office's sheet layout
     * (one block per campus and month, batches down, shifts across each figure).
     *
     * @param  list<StudentSnapshot>  $snapshots
     */
    private function grid(array $snapshots): array
    {
        $monthOf = collect($snapshots)->pluck('month', 'id');
        $ids = array_keys($monthOf->all());
        $by = ['campus_id', 'batch_id', 'shift_id'];
        $rows = [
            ...$this->countRows($ids, $by),
            // Move Out lines the page shows on the campus's own sheet but skips when it adds all campuses up.
            ...array_map(fn ($r) => [...$r, 'campus_only' => true], $this->countRows($ids, $by, 'campus_only')),
        ];

        $batchIds = array_unique(array_column($rows, 'batch_id'));
        $batches = Batch::query()->whereIn('id', array_filter($batchIds))->get()
            // Newest batch first: B24, B23, B22 ...
            ->sortByDesc(fn (Batch $b) => [strlen((string) ($b->code ?? $b->name_en)), $b->code ?? $b->name_en])
            ->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?? $b->name_en])->values()->all();

        return [
            'shifts' => Shift::query()->ordered()->get()->map(fn (Shift $s) => [
                'id' => $s->id,
                'label' => $s->name_en,
                'short' => $s->code ?? mb_substr($s->name_en, 0, 3),
            ])->all(),
            'batches' => $batches,
            'rows' => array_map(fn ($r) => [
                'month' => $monthOf[$r['student_snapshot_id']],
                'campus_id' => $r['campus_id'],
                'batch_id' => $r['batch_id'],
                'shift_id' => $r['shift_id'],
                'campus_only' => $r['campus_only'] ?? false,
                'values' => $r['values'],
                'female' => $r['female'],
            ], $rows),
        ];
    }

    /**
     * Registrations (student ID + major) that are in only one of the two months, or in both but at a
     * different campus.
     */
    private function movement(int $baseId, int $targetId): array
    {
        // Without the Move Out lines: a student who changed campus has left the old one.
        $load = fn (int $id) => $this->rows([$id])->whereNull('moved_to_campus_id')->get(['student_code', 'major_id', 'campus_id'])
            ->mapWithKeys(fn ($r) => [$r->student_code.'|'.$r->major_id => (int) $r->campus_id]);

        $base = $load($baseId);
        $target = $load($targetId);

        $joined = $target->diffKeys($base);
        $left = $base->diffKeys($target);
        $stayed = $target->intersectByKeys($base);
        $changed = $stayed->filter(fn (int $campus, string $key) => $campus !== $base[$key]);

        $campusNames = $this->names(Campus::class, $joined->merge($left)->merge($changed)->unique()->values()->all());
        $byCampus = fn (Collection $c) => $c->countBy()->map(fn ($n, $id) => ['id' => (int) $id, 'label' => $campusNames[$id] ?? 'Not set', 'total' => $n])->values()->all();

        return [
            'joined' => $joined->count(),
            'left' => $left->count(),
            'stayed' => $stayed->count(),
            'changed_campus' => $changed->count(),
            'net' => $target->count() - $base->count(),
            'joined_by_campus' => $byCampus($joined),
            'left_by_campus' => $byCampus($left),
        ];
    }

    // ---- Filter lists -----------------------------------------------------------------------

    public function filterOptions(): array
    {
        $list = fn (string $model) => $model::query()->ordered()->get()
            ->map(fn (LookupModel $m) => ['id' => $m->id, 'label' => $m->code && $model === Batch::class ? $m->code : $m->name_en])->all();

        $campuses = Campus::query()->ordered()
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->get()->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all();

        return [
            'campuses' => $campuses,
            'faculties' => $list(Faculty::class),
            'majors' => Major::query()->ordered()->get()->map(fn (Major $m) => ['id' => $m->id, 'label' => $m->name_en, 'faculty_id' => $m->faculty_id])->all(),
            'shifts' => $list(Shift::class),
            'batches' => $list(Batch::class),
            'degree_types' => DegreeType::query()->ordered()->when(self::degreeIds(), fn ($q, $ids) => $q->whereIn('id', $ids))->get()
                ->map(fn (DegreeType $d) => ['id' => $d->id, 'label' => $d->name_en])->all(),
            'year_levels' => range(1, (int) config('students.max_year_level')),
        ];
    }

    /**
     * @param  class-string<LookupModel>  $model
     * @return array<int, string> id => English name, in setup order
     */
    private function names(string $model, array $ids): array
    {
        return $model::query()->ordered()->whereIn('id', array_values(array_filter($ids)))->pluck('name_en', 'id')->all();
    }
}
