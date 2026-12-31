<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Major;
use App\Models\Shift;
use App\Models\StudentSnapshot;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The Student Report on screen: the same saved months and counting rules as the exported sheet
 * (StudentReport), grouped by month, semester or academic year and broken down by campus, batch,
 * major and shift. Every figure is also counted for female students.
 *
 * Two kinds of figure:
 *  - state (Active, Unpaid, status counts): taken from the LAST saved month of a period, never added up.
 *  - movement (New, Left): added up over the months of the period. Unknown (null) when no month of the
 *    period has a saved month before it.
 */
class StudentDashboard
{
    public const PERIODS = ['month', 'semester', 'year'];

    /** How many periods the trend shows. Also limits how many saved months are read. */
    private const TREND = ['month' => 12, 'semester' => 6, 'year' => 5];

    private const FLOWS = [
        'new_total', 'new_active', 'new_unpaid', 'transferred', 're_enrolled', 'campus_move_in',
        'left_total', 'campus_move_out', 'deferred', 'dropout', 'graduated',
    ];

    private const NEW_PARTS = ['new_active', 'new_unpaid', 'transferred', 're_enrolled', 'campus_move_in'];

    /** Filter and breakdown name => snapshot column. */
    private const DIMENSIONS = ['campus' => 'campus_id', 'batch' => 'batch_id', 'major' => 'major_id', 'shift' => 'shift_id'];

    private string $period;

    /**
     * @param  array<string, mixed>  $filters  month, period, campus_id, batch_id, major_id, shift_id
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private array $filters, private ?array $campusIds)
    {
        $this->period = $filters['period'] ?? 'month';
    }

    public function toArray(): array
    {
        $saved = StudentSnapshot::query()->orderBy('month')->get(['id', 'month']);
        $months = $saved->reverse()->map(fn ($s) => ['month' => $s->month, 'label' => MonthlyReport::label($s->month)])->values()->all();
        $target = empty($this->filters['month']) ? $saved->last() : $saved->firstWhere('month', $this->filters['month']);

        if (! $target) {
            return ['month' => null, 'months' => $months];
        }

        $upTo = $saved->where('month', '<=', $target->month)->values();
        // Periods that have a saved month, oldest first; the last one holds the chosen month.
        $periods = $upTo->groupBy(fn ($s) => $this->periodKey($s->month))->take(-self::TREND[$this->period]);
        $keys = $periods->keys()->all();
        $current = $keys[count($keys) - 1];
        $previous = $keys[count($keys) - 2] ?? null;

        // The month before the first one read, so its New and Left figures are known.
        $firstMonth = $periods->first()->first()->month;
        $before = $upTo->where('month', '<', $firstMonth)->last();
        $beforeRows = $before ? $this->rows($before->id) : null;

        $trend = [];
        // bucket ("all", "campus:3", "campus:3/major:7" ...) => period key => figures
        $buckets = [];
        $options = [];

        foreach ($periods as $periodKey => $snapshots) {
            foreach ($snapshots as $i => $snapshot) {
                $rows = $this->rows($snapshot->id);
                $last = $beforeRows?->keyBy(fn ($r) => StudentReport::registrationKey($r));
                $closing = $i === $snapshots->count() - 1;
                // Only the two periods being compared need the breakdowns.
                $detailed = $periodKey === $current || $periodKey === $previous;

                $trend[$periodKey] ??= $this->blank();
                if ($last !== null) {
                    $this->startFlows($trend[$periodKey]);
                    foreach ($buckets as &$byPeriod) {
                        if (isset($byPeriod[$periodKey])) {
                            $this->startFlows($byPeriod[$periodKey]);
                        }
                    }
                    unset($byPeriod);
                }

                foreach ($rows as $row) {
                    // Options come from the unfiltered list, so a chosen filter does not hide the others.
                    if ($detailed) {
                        foreach (self::DIMENSIONS as $name => $column) {
                            $options[$name][(int) $row->{$column}] = true;
                        }
                    }
                    if (! $this->matches($row)) {
                        continue;
                    }

                    // Classified before filtering by shift: changing shift does not make a student new.
                    $moves = $last === null ? [] : StudentReport::movements($row, $last->get(StudentReport::registrationKey($row)));
                    $counts = $this->figures($row, $moves, $closing);
                    if ($counts === []) {
                        continue;
                    }

                    // Moved to a campus that is also in these totals: Move Out only on the old campus's own figures.
                    $campusOnly = MovedOutStudents::countedElsewhere($row, MovedOutStudents::view($this->filters['campus_id'] ?? null, $this->campusIds));
                    if (! $campusOnly) {
                        $this->add($trend[$periodKey], $counts, $row->gender === 'F');
                    }
                    if (! $detailed) {
                        continue;
                    }
                    foreach ($this->bucketsOf($row, $campusOnly) as $bucket) {
                        if (! isset($buckets[$bucket][$periodKey])) {
                            $buckets[$bucket][$periodKey] = $this->blank();
                            if ($last !== null) {
                                $this->startFlows($buckets[$bucket][$periodKey]);
                            }
                        }
                        $this->add($buckets[$bucket][$periodKey], $counts, $row->gender === 'F');
                    }
                }

                $beforeRows = $rows;
            }
        }

        $labels = $this->labels($options);
        // A group missing from a period has no students there: 0, or unknown where the period's movements are.
        $pair = fn (string $bucket) => [
            'current' => $buckets[$bucket][$current] ?? $this->emptyLike($trend[$current]),
            'previous' => $previous === null ? null : ($buckets[$bucket][$previous] ?? $this->emptyLike($trend[$previous])),
        ];
        $breakdown = function (string $name, string $prefix = '') use ($labels, $buckets, $pair) {
            return collect($labels[$name])
                ->filter(fn ($label, $id) => isset($buckets["{$prefix}{$name}:{$id}"]))
                ->map(fn ($label, $id) => ['id' => $id, 'label' => $label, ...$pair("{$prefix}{$name}:{$id}")])
                ->values()->all();
        };

        return [
            'month' => $target->month,
            'month_label' => MonthlyReport::label($target->month),
            'months' => $months,
            'period' => $this->period,
            'period_label' => $this->periodLabel($current),
            'previous_label' => $previous === null ? null : $this->periodLabel($previous),
            // Saved months each compared period is built from (a semester may have only some saved).
            'period_months' => $periods[$current]->map(fn ($s) => MonthlyReport::label($s->month))->values()->all(),
            'options' => collect($labels)->map(fn (array $l) => collect($l)->filter(fn ($label, $id) => $id > 0)
                ->map(fn ($label, $id) => ['id' => $id, 'label' => $label])->values()->all())->all(),
            ...$pair('all'),
            'trend' => collect($trend)->map(fn ($values, $key) => ['key' => $key, 'label' => $this->periodLabel($key), 'values' => $values])->values()->all(),
            'breakdowns' => collect(array_keys(self::DIMENSIONS))->mapWithKeys(fn ($name) => [$name => $breakdown($name)])->all(),
            'campuses' => collect($breakdown('campus'))->map(fn (array $campus) => [
                ...$campus,
                'batch' => $breakdown('batch', "campus:{$campus['id']}/"),
                'major' => $breakdown('major', "campus:{$campus['id']}/"),
                'shift' => $breakdown('shift', "campus:{$campus['id']}/"),
            ])->all(),
        ];
    }

    /** One saved month, limited to the user's campuses and the report's degrees. */
    private function rows(int $snapshotId): Collection
    {
        return DB::table('student_snapshot_rows')
            ->where('student_snapshot_id', $snapshotId)
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('campus_id', $this->campusIds))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')))
            ->get(['student_code', 'gender', 'campus_id', 'moved_to_campus_id', 'major_id', 'shift_id', 'batch_id', 'term_status', 'is_transfer']);
    }

    private function matches(object $row): bool
    {
        foreach (self::DIMENSIONS as $column) {
            if (! empty($this->filters[$column]) && (int) $row->{$column} !== (int) $this->filters[$column]) {
                return false;
            }
        }

        return true;
    }

    /**
     * The figures one row adds 1 to. State figures only in the closing month of a period.
     *
     * @return list<string>
     */
    private function figures(object $row, array $moves, bool $closing): array
    {
        $keys = [];
        foreach ($moves as $move) {
            $keys[] = $move;
            $keys[] = in_array($move, self::NEW_PARTS, true) ? 'new_total' : 'left_total';
        }
        if (! $closing) {
            return $keys;
        }

        $config = config('students.monthly_report');
        $status = $row->term_status;
        if (in_array($status, (array) $config['active'], true)) {
            $keys[] = 'active';
            $keys[] = in_array($status, (array) $config['unpaid'], true) ? 'unpaid' : 'paid';
            $keys[] = "status_{$status}";
        } elseif (in_array($status, (array) $config['left'], true)) {
            $keys[] = 'left_record';
            $keys[] = "status_{$status}";
        }

        return $keys;
    }

    /** @return list<string> */
    private function bucketsOf(object $row, bool $campusOnly): array
    {
        $campus = 'campus:'.(int) $row->campus_id;
        $buckets = ['all', $campus];
        foreach (['batch', 'major', 'shift'] as $name) {
            $own = "{$name}:".(int) $row->{self::DIMENSIONS[$name]};
            array_push($buckets, $own, "{$campus}/{$own}");
        }

        return $campusOnly ? array_values(array_filter($buckets, fn ($b) => str_starts_with($b, 'campus:'))) : $buckets;
    }

    /** Figures of one group: [all students, female students] per key. Movements start unknown. */
    private function blank(): array
    {
        $config = config('students.monthly_report');
        $statuses = array_map(fn ($s) => "status_{$s}", array_unique([...$config['active'], ...$config['left']]));
        $state = array_fill_keys(['active', 'paid', 'unpaid', 'left_record', ...$statuses], [0, 0]);

        return [...$state, ...array_fill_keys(self::FLOWS, null)];
    }

    private function startFlows(array &$values): void
    {
        foreach (self::FLOWS as $key) {
            $values[$key] ??= [0, 0];
        }
    }

    private function emptyLike(array $total): array
    {
        return array_map(fn ($v) => $v === null ? null : [0, 0], $total);
    }

    private function add(array &$values, array $keys, bool $female): void
    {
        foreach ($keys as $key) {
            $values[$key] ??= [0, 0];
            $values[$key][0]++;
            $values[$key][1] += $female ? 1 : 0;
        }
    }

    /**
     * Names of every campus, batch, major and shift in the compared periods; id 0 = not filled in.
     *
     * @return array<string, array<int, string>> in display order
     */
    private function labels(array $options): array
    {
        $ordered = fn (string $model, array $ids) => $model::query()->ordered()->whereIn('id', $ids)->pluck('name_en', 'id')->all();
        $labels = [];
        foreach (array_keys(self::DIMENSIONS) as $name) {
            $ids = array_keys($options[$name] ?? []);
            $labels[$name] = match ($name) {
                'campus' => $ordered(Campus::class, $ids),
                'major' => $ordered(Major::class, $ids),
                'shift' => $ordered(Shift::class, $ids),
                // Newest batch first (B24, B23 ...), as on the exported sheet.
                'batch' => Batch::query()->whereIn('id', $ids)->get()
                    ->sortByDesc(fn (Batch $b) => [strlen((string) ($b->code ?: $b->name_en)), $b->code ?: $b->name_en])
                    ->mapWithKeys(fn (Batch $b) => [$b->id => $b->code ?: $b->name_en])->all(),
            };
            if (in_array(0, $ids, true)) {
                $labels[$name][0] = "No {$name}";
            }
        }

        return $labels;
    }

    // ---- Periods ------------------------------------------------------------------------------

    /** Sortable key of the period a month belongs to: "2026-12", "2026-S1" or "2026". */
    private function periodKey(string $month): string
    {
        if ($this->period === 'month') {
            return $month;
        }

        $date = CarbonImmutable::createFromFormat('!Y-m', $month);
        $start = (int) config('students.academic_year_start_month');
        $year = $date->month >= $start ? $date->year : $date->year - 1;
        if ($this->period === 'year') {
            return (string) $year;
        }
        $semester = intdiv(($date->month - $start + 12) % 12, (int) config('students.report_semester_months')) + 1;

        return "{$year}-S{$semester}";
    }

    private function periodLabel(int|string $key): string
    {
        $key = (string) $key;
        if ($this->period === 'month') {
            return MonthlyReport::label($key);
        }
        $year = (int) substr($key, 0, 4);
        $years = $year.'–'.($year + 1);

        return $this->period === 'year' ? $years : 'Semester '.substr($key, -1).' · '.$years;
    }
}
