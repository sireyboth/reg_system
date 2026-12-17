<?php

namespace App\Services\Reports;

use App\Models\AcademicYear;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\ClassRoom;
use App\Models\Faculty;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\StudentSnapshot;
use App\Models\StudentTransfer;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The registrar's one-page "Monthly students statistics" for one campus (or all) and one month, read live
 * from the main list: current, dropped, new, unpaid, paid and absent students by batch and shift or
 * faculty, yearly figures, rooms used and student groups.
 *
 * Definitions follow the Monthly Report (Bachelor and Associate only):
 *  - status: the student's current semester status (newest term record of their current year/semester);
 *  - Current = active statuses (Active, Re-enrolled, Campus Move In, Unpaid, Transferred); Drop = drop statuses (move out, deferred, dropout);
 *  - Unpaid = semester status Unpaid; Paid = the other current students ("PAID From ACC" is not used);
 *  - In = re-enrolled, campus move in or transferred from another school;
 *  - New = registered (Date Register) in the month;
 *  - dropped this month = dropped now but active in the last saved month before this one;
 *  - only Current and Drop students are counted in the batch tables. Any other status (Add Subject, Retake
 *    Subject, Other...: e.g. a B18 student registered again under B24 only to retake a subject) is not added
 *    to the batch's figures and is shown on its own in "Other registrations".
 *
 * Every table is returned in one generic shape so the page can draw them all the same way:
 *  ['title', 'columns', 'rows' => [['label', 'year', 'values']], 'total' => values]
 */
class MonthlyStatistics
{
    /** @param  array{campus_id?: int|string|null, month?: string|null}  $filters */
    public function __construct(private array $filters) {}

    public function toArray(): array
    {
        $month = CarbonImmutable::createFromFormat('!Y-m', $this->filters['month'] ?? now()->format('Y-m'));
        $config = config('students.monthly_report');
        $activeCodes = (array) $config['active'];
        $dropCodes = (array) $config['drop'];
        $unpaidCodes = (array) ($config['unpaid'] ?? []);
        $inCodes = ['re_enrolled', 'campus_move_in', ...(array) ($config['transferred'] ?? [])];

        $students = $this->students();
        $ids = $students->pluck('id')->all();
        $records = $this->termRecords($ids);
        $transfers = array_flip(StudentTransfer::query()->whereIn('student_id', $ids)->pluck('student_id')->all());
        $facultyOf = Major::query()->pluck('faculty_id', 'id')->all();

        // The last saved month before this one, for "last month" and "dropped this month".
        $previous = StudentSnapshot::query()->where('month', '<', $month->format('Y-m'))->orderByDesc('month')->first(['id', 'month']);
        $previousActive = $previous ? $this->activeInSnapshot($previous->id, $activeCodes) : null;

        // One flat row per student with everything the tables count.
        $rows = $students->map(function ($s) use ($records, $transfers, $facultyOf, $activeCodes, $dropCodes, $unpaidCodes, $inCodes, $month, $previousActive) {
            $own = $records[$s->id] ?? collect();
            $current = $own->where('year_level', $s->current_year_level)->where('semester', $s->current_semester)->sortByDesc('id')->first();
            $status = $current->status ?? null;
            $isActive = in_array($status, $activeCodes, true);
            $isDrop = in_array($status, $dropCodes, true);
            $firstDrop = $own->filter(fn ($r) => in_array($r->status, $dropCodes, true))->sortBy(fn ($r) => [$r->year_level, $r->semester])->first();
            $registered = $s->registered_at ? CarbonImmutable::parse($s->registered_at) : null;

            return (object) [
                'status' => $status,
                'batch' => $s->batch_id,
                'shift' => $s->shift_id,
                'faculty' => $facultyOf[$s->major_id] ?? null,
                'group' => $s->class_group_id,
                'year' => $s->current_year_level,
                'active' => $isActive,
                'drop' => $isDrop,
                'in' => in_array($status, $inCodes, true) || isset($transfers[$s->id]),
                // Unpaid = semester status "Unpaid"; a blank "PAID From ACC" does not make a student unpaid.
                'paid' => ! in_array($status, $unpaidCodes, true),
                'absent' => $s->absent_option_id !== null,
                'new' => $registered !== null && $registered->format('Y-m') === $month->format('Y-m'),
                'drop_year' => $firstDrop->year_level ?? $s->current_year_level,
                'dropped_this_month' => $isDrop && $previousActive !== null && isset($previousActive[$s->id]),
                // Active term records, as "year-semester" keys, for the yearly statistics.
                'terms' => $own->filter(fn ($r) => in_array($r->status, $activeCodes, true))->map(fn ($r) => "{$r->year_level}-{$r->semester}")->unique()->values()->all(),
            ];
        });

        // Only Current and Drop students make up a batch; the others get their own table.
        [$rows, $others] = $rows->partition(fn ($r) => $r->active || $r->drop);
        $rows = $rows->values();

        $batches = $this->batches($rows);
        $shifts = Shift::query()->ordered()->get();
        $faculties = Faculty::query()->whereIn('id', $rows->pluck('faculty')->filter()->unique()->all())->ordered()->get();
        $shiftCols = $shifts->map(fn (Shift $s) => ['key' => $s->id, 'label' => $this->shiftShort($s)])->all();
        $facultyCols = $faculties->map(fn (Faculty $f) => ['key' => $f->id, 'label' => $f->code ?: MajorDetailReport::initials($f->name_en)])->all();
        $byBatch = $rows->groupBy('batch');
        $yearOf = fn ($batchId) => $this->yearLabel($byBatch[$batchId] ?? collect());

        // Count rows matching $where, split by $by ('shift' or 'faculty'), per batch, with a total column.
        $split = function (string $title, string $tone, string $by, callable $where) use ($batches, $byBatch, $shiftCols, $facultyCols, $yearOf) {
            $cols = $by === 'shift' ? $shiftCols : $facultyCols;
            $tableRows = $batches->map(function (Batch $b) use ($byBatch, $cols, $by, $where, $yearOf) {
                $mine = ($byBatch[$b->id] ?? collect())->filter($where);
                $values = array_map(fn ($c) => $mine->where($by, $c['key'])->count(), $cols);

                return ['label' => $this->batchLabel($b), 'year' => $yearOf($b->id), 'values' => [...$values, array_sum($values)]];
            })->values()->all();

            return $this->table($title, $tone, [...array_column($cols, 'label'), 'Total'], $tableRows);
        };

        // Y1 to Y5 like the sheet, more if a student is further on.
        $maxYear = max(5, (int) $rows->max('year'), (int) $rows->max('drop_year'));
        $semesters = (int) config('students.semesters_per_year', 2);

        $tables = [
            'current' => $split('Current students', 'navy', 'shift', fn ($r) => $r->active),
            'statistics' => $this->table('Current statistics', 'green', ['All', 'Out', 'In', 'Current', '% Active', '% Drop'], $batches->map(function (Batch $b) use ($byBatch) {
                $mine = $byBatch[$b->id] ?? collect();
                $all = $mine->count();
                $out = $mine->where('drop', true)->count();
                $current = $mine->where('active', true)->count();

                return ['label' => $this->batchLabel($b), 'year' => null, 'values' => [$all, $out, $mine->where('in', true)->count(), $current, $this->pct($current, $all), $this->pct($out, $all)]];
            })->values()->all(), percentColumns: [4, 5]),
            'monthly' => $this->table('Current students this month', 'navy', [
                $previous ? strtoupper(CarbonImmutable::createFromFormat('!Y-m', $previous->month)->format('M')) : 'Last month',
                'New', 'Drop', strtoupper($month->format('M')), 'Change',
            ], $batches->map(function (Batch $b) use ($byBatch, $previousActive, $yearOf) {
                $mine = $byBatch[$b->id] ?? collect();
                $before = $previousActive === null ? null : collect($previousActive)->filter(fn ($batch) => $batch === $b->id)->count();
                $now = $mine->where('active', true)->count();

                return ['label' => $this->batchLabel($b), 'year' => $yearOf($b->id), 'values' => [
                    $before, $mine->where('new', true)->count(), $previousActive === null ? null : $mine->where('dropped_this_month', true)->count(), $now, $before === null ? null : $now - $before,
                ]];
            })->values()->all()),
            'drop_month' => $split('Drop out students this month', 'maroon', 'shift', fn ($r) => $r->dropped_this_month),
            'drop_yearly' => $this->table('Drop out students (by year)', 'maroon', [...array_map(fn ($y) => "Y{$y}", range(1, $maxYear)), 'Total'], $batches->map(function (Batch $b) use ($byBatch, $maxYear) {
                $drops = ($byBatch[$b->id] ?? collect())->where('drop', true);
                $values = array_map(fn ($y) => $drops->where('drop_year', $y)->count(), range(1, $maxYear));

                return ['label' => $this->batchLabel($b), 'year' => null, 'values' => [...$values, array_sum($values)]];
            })->values()->all()),
            'new_month' => $split('New students this month', 'green', 'shift', fn ($r) => $r->new),
            'in_faculty' => $split('New students by faculty (transfer, re-enrol, move in)', 'green', 'faculty', fn ($r) => $r->in),
            'unpaid_shift' => $split('Unpaid students', 'brown', 'shift', fn ($r) => $r->active && ! $r->paid),
            'unpaid_faculty' => $split('Unpaid students by faculty', 'brown', 'faculty', fn ($r) => $r->active && ! $r->paid),
            'paid_shift' => $split('Paid students', 'darkgreen', 'shift', fn ($r) => $r->active && $r->paid),
            'active_faculty' => $split('Statistic by faculty', 'darkgreen', 'faculty', fn ($r) => $r->active),
            'absent_shift' => $split('Absence students', 'purple', 'shift', fn ($r) => $r->absent),
            'absent_faculty' => $split('Absence by faculty', 'purple', 'faculty', fn ($r) => $r->absent),
            'drop_faculty' => $split('Drop out students (by faculty)', 'maroon', 'faculty', fn ($r) => $r->drop),
            'yearly' => $this->table('Yearly statistics', 'maroon',
                collect(range(1, $maxYear))->flatMap(fn ($y) => array_map(fn ($s) => "Y{$y}S{$s}", range(1, $semesters)))->all(),
                $batches->map(function (Batch $b) use ($byBatch, $maxYear, $semesters) {
                    $mine = $byBatch[$b->id] ?? collect();
                    $values = [];
                    foreach (range(1, $maxYear) as $y) {
                        foreach (range(1, $semesters) as $s) {
                            $n = $mine->filter(fn ($r) => in_array("{$y}-{$s}", $r->terms, true))->count();
                            $values[] = $n ?: null; // blank, as in the sheet, for terms the batch has not reached
                        }
                    }

                    return ['label' => $this->batchLabel($b), 'year' => null, 'values' => $values];
                })->values()->all(), withTotal: false),
            'rooms' => $this->roomsTable($batches, $byBatch, $shifts, $shiftCols),
            'status' => $this->table('Current student status', 'gold', ['Start', 'Drop', 'Current', 'Paid', 'Unpaid'], $batches->map(function (Batch $b) use ($byBatch) {
                $mine = $byBatch[$b->id] ?? collect();
                $active = $mine->where('active', true);

                return ['label' => $this->batchLabel($b), 'year' => null, 'values' => [
                    $mine->count(), $mine->where('drop', true)->count(), $active->count(), $active->where('paid', true)->count(), $active->where('paid', false)->count(),
                ]];
            })->values()->all()),
            'groups' => $this->groupsTable($batches, $byBatch),
            'other_status' => $this->otherStatusTable($others->values()),
        ];

        $campus = ! empty($this->filters['campus_id']) ? Campus::query()->find($this->filters['campus_id']) : null;
        $academicYear = AcademicYear::query()->whereDate('start_date', '<=', $month->endOfMonth())->whereDate('end_date', '>=', $month->startOfMonth())->first()
            ?? AcademicYear::query()->where('is_current', true)->first();

        return [
            'campus' => $campus ? ['id' => $campus->id, 'label' => $campus->name_en, 'code' => $campus->code ?: MajorDetailReport::initials($campus->name_en)] : null,
            'month' => $month->format('Y-m'),
            'month_name' => $month->format('F'),
            'from' => $month->startOfMonth()->format('D, M j, Y'),
            'to' => $month->endOfMonth()->format('D, M j, Y'),
            'academic_year' => $academicYear?->name_en,
            'previous_month' => $previous?->month,
            'reported_at' => now()->toIso8601String(),
            'campuses' => Campus::query()->ordered()->get()->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all(),
            'tables' => $tables,
        ];
    }

    /** The students the user may see, with only the report's degrees. */
    private function students(): Collection
    {
        return Student::query()
            ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('campus_id', $this->filters['campus_id']))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')))
            ->get(['id', 'batch_id', 'shift_id', 'major_id', 'class_group_id', 'current_year_level', 'current_semester', 'registered_at', 'paid_option_id', 'absent_option_id']);
    }

    /** @return Collection<int, Collection> student id => term records */
    private function termRecords(array $ids): Collection
    {
        return collect(array_chunk($ids, 1000))
            ->flatMap(fn ($chunk) => DB::table('student_term_records')->whereIn('student_id', $chunk)->get(['id', 'student_id', 'year_level', 'semester', 'status']))
            ->groupBy('student_id');
    }

    /** @return array<int, int|null> student id => batch id, for students active in a saved month */
    private function activeInSnapshot(int $snapshotId, array $activeCodes): array
    {
        return DB::table('student_snapshot_rows')
            ->where('student_snapshot_id', $snapshotId)
            ->whereIn('term_status', $activeCodes ?: ['__none__'])
            ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('campus_id', $this->filters['campus_id']))
            ->whereNotNull('student_id')
            ->pluck('batch_id', 'student_id')
            ->map(fn ($b) => $b === null ? null : (int) $b)
            ->all();
    }

    /** Batches with students, oldest first like the sheet (B21, B22, ...), B before G. */
    private function batches(Collection $rows): Collection
    {
        return Batch::query()->whereIn('id', $rows->pluck('batch')->filter()->unique()->all())->get()
            ->sortBy(fn (Batch $b) => [str_starts_with((string) $b->code, 'B') ? 0 : 1, strlen((string) ($b->code ?: $b->name_en)), $b->code ?: $b->name_en])
            ->values();
    }

    /** Rooms in use (from Students by Class) and active students, per batch and shift. */
    private function roomsTable(Collection $batches, Collection $byBatch, Collection $shifts, array $shiftCols): array
    {
        $rooms = ClassRoom::query()
            ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('campus_id', $this->filters['campus_id']))
            ->get(['campus_id', 'batch_id', 'shift_id', 'room']);
        $rows = [];
        foreach ($batches as $b) {
            $mine = $rooms->where('batch_id', $b->id);
            $roomCounts = $shifts->map(fn (Shift $s) => $mine->where('shift_id', $s->id)->map(fn ($r) => "{$r->campus_id}|".mb_strtolower($r->room))->unique()->count())->all();
            $students = $shifts->map(fn (Shift $s) => ($byBatch[$b->id] ?? collect())->where('active', true)->where('shift', $s->id)->count())->all();
            $rows[] = ['label' => $this->batchLabel($b), 'year' => 'Rooms', 'values' => [...$roomCounts, array_sum($roomCounts)]];
            $rows[] = ['label' => $this->batchLabel($b), 'year' => 'Students', 'values' => [...$students, array_sum($students)]];
        }
        $table = $this->table('Rooms used', 'navy', [...array_column($shiftCols, 'label'), 'Total'], $rows, withTotal: false);
        // Totals: rooms and students separately.
        $sum = fn (string $kind) => array_map(fn ($i) => array_sum(array_map(fn ($r) => $r['values'][$i], array_filter($rows, fn ($r) => $r['year'] === $kind))), array_keys($rows[0]['values'] ?? []));
        $table['totals'] = [['label' => 'Total', 'year' => 'Rooms', 'values' => $sum('Rooms')], ['label' => 'Total', 'year' => 'Students', 'values' => $sum('Students')]];

        return $table;
    }

    /**
     * Registrations not counted in the batch tables (Add Subject, Retake Subject, Other...), per batch and
     * semester status, so the main figures stay the batch's own students.
     */
    private function otherStatusTable(Collection $others): array
    {
        $labels = LookupOption::query()->where('type', 'term_status')->ordered()->pluck('name_en', 'code');
        // Add Subject, Retake Subject, Other first, then the rest in Academic Setup order; no status last.
        $order = array_flip(array_values(array_unique(['add_subject', 'retake_subject', 'other', ...$labels->keys()->all()])));
        $codes = $others->pluck('status')->unique()->sortBy(fn ($c) => $c === null ? PHP_INT_MAX : ($order[$c] ?? PHP_INT_MAX - 1))->values();
        $cols = $codes->map(fn ($c) => $c === null ? 'No status' : ($labels[$c] ?? $c))->all();
        $byBatch = $others->groupBy('batch');

        return $this->table('Other registrations (add / retake subject..., not counted above)', 'gold', [...$cols, 'Total'],
            $this->batches($others)->map(function (Batch $b) use ($byBatch, $codes) {
                $mine = $byBatch[$b->id] ?? collect();
                $values = $codes->map(fn ($c) => $mine->filter(fn ($r) => $r->status === $c)->count())->all();

                return ['label' => $this->batchLabel($b), 'year' => null, 'values' => [...$values, array_sum($values)]];
            })->values()->all());
    }

    /** Active students per student group (A, B, ...) for each batch. */
    private function groupsTable(Collection $batches, Collection $byBatch): array
    {
        $groupIds = $byBatch->flatten(1)->where('active', true)->pluck('group')->filter()->unique()->all();
        $groups = ClassGroup::query()->whereIn('id', $groupIds)->get()->sortBy(fn (ClassGroup $g) => $g->code ?: $g->name_en)->values();
        $cols = [...$groups->map(fn (ClassGroup $g) => $g->code ?: $g->name_en)->all(), 'Other', 'Total'];

        return $this->table('Students by group', 'navy', $cols, $batches->map(function (Batch $b) use ($byBatch, $groups) {
            $active = ($byBatch[$b->id] ?? collect())->where('active', true);
            $values = $groups->map(fn (ClassGroup $g) => $active->where('group', $g->id)->count())->all();
            $other = $active->whereNull('group')->count();

            return ['label' => $this->batchLabel($b), 'year' => null, 'values' => [...$values, $other, $active->count()]];
        })->values()->all());
    }

    /**
     * @param  list<string>  $columns
     * @param  list<array{label: string, year: string|null, values: list<int|string|null>}>  $rows
     * @param  list<int>  $percentColumns  columns whose total is worked out from the others, not summed
     */
    private function table(string $title, string $tone, array $columns, array $rows, bool $withTotal = true, array $percentColumns = []): array
    {
        $total = null;
        if ($withTotal) {
            $total = [];
            foreach (array_keys($columns) as $i) {
                if (in_array($i, $percentColumns, true)) {
                    $total[] = null;

                    continue;
                }
                // Sum the numbers; a column with no numbers at all (e.g. last month not saved) stays empty.
                $numbers = array_filter(array_map(fn ($r) => $r['values'][$i] ?? null, $rows), 'is_int');
                $total[] = $numbers === [] && $rows !== [] && ($rows[0]['values'][$i] ?? null) === null ? null : array_sum($numbers);
            }
            // Statistics: totals of the percentage columns from the totals of All, Out and Current.
            if ($percentColumns !== []) {
                $total[4] = $this->pct($total[3], $total[0]);
                $total[5] = $this->pct($total[1], $total[0]);
            }
        }

        return ['title' => $title, 'tone' => $tone, 'columns' => $columns, 'rows' => $rows, 'total' => $total];
    }

    private function pct(int $part, int $whole): string
    {
        return $whole > 0 ? round($part / $whole * 100).'%' : '—';
    }

    /** "Y4": the study year most of the batch is in. */
    private function yearLabel(Collection $rows): ?string
    {
        $year = $rows->where('active', true)->pluck('year')->filter()->countBy()->sortDesc()->keys()->first()
            ?? $rows->pluck('year')->filter()->countBy()->sortDesc()->keys()->first();

        return $year ? "Y{$year}" : null;
    }

    private function batchLabel(Batch $b): string
    {
        return $b->code ?: $b->name_en;
    }

    /** MOR / AFT / EVE / WK, as in the sheet. */
    private function shiftShort(Shift $s): string
    {
        if ($s->code) {
            return mb_strtoupper($s->code);
        }

        return match (mb_strtolower(mb_substr($s->name_en, 0, 3))) {
            'mor' => 'MOR', 'aft' => 'AFT', 'eve' => 'EVE', 'wee' => 'WK',
            default => mb_strtoupper(mb_substr($s->name_en, 0, 3)),
        };
    }
}
