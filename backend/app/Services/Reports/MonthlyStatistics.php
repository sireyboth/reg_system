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
    /**
     * @param  array{campus_id?: int|string|null, month?: string|null}  $filters
     * @param  list<int>|null  $campusIds  the user's campuses (null = every campus), applied to saved months
     * @param  bool  $femaleOnly  count female students only, for the female figures on screen (see withFemale)
     */
    public function __construct(private array $filters, private ?array $campusIds = null, private bool $femaleOnly = false) {}

    /**
     * Puts the female figures next to every table: the whole report counted again over female students, then
     * matched by row and column name (a column or row with no female student is 0). Percentages have none.
     */
    public static function withFemale(array $report, array $female): array
    {
        // "Total" and the month names appear more than once in a table, so each repeat gets its own key.
        $keys = function (array $columns): array {
            $seen = [];

            return array_map(function ($c) use (&$seen) {
                return $c.'#'.($seen[$c] = ($seen[$c] ?? 0) + 1);
            }, $columns);
        };

        foreach ($report['tables'] as $name => &$table) {
            $theirs = $female['tables'][$name];
            $columns = $keys($theirs['columns']);
            $align = function (array $values, ?array $of) use ($keys, $table, $columns) {
                // Empty as well as missing: "Rooms used" has no values when there is no female student at all.
                $byColumn = $of ? array_combine($columns, $of) : [];

                return array_map(fn ($value, $key) => is_int($value) ? (int) ($byColumn[$key] ?? 0) : null, $values, $keys($table['columns']));
            };
            $rows = collect($theirs['rows'])->keyBy(fn ($r) => "{$r['label']}|".($name === 'rooms' ? $r['year'] : ''));
            foreach ($table['rows'] as &$row) {
                $match = $rows["{$row['label']}|".($name === 'rooms' ? $row['year'] : '')] ?? null;
                // A room is not male or female: only the students line of "Rooms used" has female figures.
                $row['female'] = $row['year'] === 'Rooms' ? null : $align($row['values'], $match['values'] ?? null);
            }
            unset($row);
            if ($table['total'] !== null) {
                $table['female_total'] = $align($table['total'], $theirs['total']);
            }
            foreach ($table['totals'] ?? [] as $i => $total) {
                $table['totals'][$i]['female'] = $total['year'] === 'Rooms' ? null : $align($total['values'], $theirs['totals'][$i]['values'] ?? null);
            }
        }
        unset($table);

        $months = collect($female['by_month']['months'])->keyBy('month');
        foreach ($report['by_month']['months'] as &$month) {
            $month['female'] = $months[$month['month']]['values'] ?? null;
        }
        unset($month);

        return $report;
    }

    public function toArray(): array
    {
        $month = CarbonImmutable::createFromFormat('!Y-m', $this->filters['month'] ?? now()->format('Y-m'));
        $config = config('students.monthly_report');
        $activeCodes = (array) $config['active'];
        $dropCodes = (array) $config['drop'];
        $unpaidCodes = (array) ($config['unpaid'] ?? []);
        $transferredCodes = (array) ($config['transferred'] ?? []);
        $inCodes = ['re_enrolled', 'campus_move_in', ...$transferredCodes];
        $parts = (array) ($config['term_statuses'] ?? []);

        $students = $this->students();
        $ids = $students->pluck('id')->all();
        $records = $this->termRecords($ids);
        $transfers = array_flip(StudentTransfer::query()->whereIn('student_id', $ids)->pluck('student_id')->all());
        $facultyOf = Major::query()->pluck('faculty_id', 'id')->all();

        // The last saved month before this one, for "last month" and "dropped this month".
        $previous = StudentSnapshot::query()->where('month', '<', $month->format('Y-m'))->orderByDesc('month')->first(['id', 'month']);
        $previousActive = $previous ? $this->activeInSnapshot($previous->id, $activeCodes) : null;

        // One flat row per student with everything the tables count.
        $rows = $students->map(function ($s) use ($records, $transfers, $facultyOf, $activeCodes, $dropCodes, $unpaidCodes, $inCodes, $transferredCodes, $parts, $month, $previousActive) {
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
                'transfer' => in_array($status, $transferredCodes, true) || isset($transfers[$s->id]),
                'part' => $this->part($status, $isActive, $isDrop, isset($transfers[$s->id]), $transferredCodes, $parts),
                'absent' => $s->absent_option_id !== null,
                'new' => $registered !== null && $registered->format('Y-m') === $month->format('Y-m'),
                'drop_year' => $firstDrop->year_level ?? $s->current_year_level,
                'dropped_this_month' => $isDrop && $previousActive !== null && isset($previousActive[$s->id]),
                // Active term records, as "year-semester" keys, for the yearly statistics.
                'terms' => $own->filter(fn ($r) => in_array($r->status, $activeCodes, true))->map(fn ($r) => "{$r->year_level}-{$r->semester}")->unique()->values()->all(),
            ];
        })->concat($this->movedOut($facultyOf, $activeCodes, $previousActive));

        $allRows = $rows; // every registration, for the month-by-month figures (Total, Other...)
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
            'movement' => $this->movementTable($batches, $byBatch, $yearOf),
            'movement_compare' => $this->compareTable($rows, $previous, $month, $activeCodes, $dropCodes, $transferredCodes, $parts),
            'current' => $split('Current students', 'navy', 'shift', fn ($r) => $r->active),
            'statistics' => $this->withPercentTotals($this->table('Current statistics', 'green', ['All', 'Out', 'In', 'Current', '% Active', '% Drop'], $batches->map(function (Batch $b) use ($byBatch) {
                $mine = $byBatch[$b->id] ?? collect();
                $all = $mine->count();
                $out = $mine->where('drop', true)->count();
                $current = $mine->where('active', true)->count();

                return ['label' => $this->batchLabel($b), 'year' => null, 'values' => [$all, $out, $mine->where('in', true)->count(), $current, $this->pct($current, $all), $this->pct($out, $all)]];
            })->values()->all(), percentColumns: [4, 5]), all: 0, active: 3, drop: 1, activePct: 4, dropPct: 5),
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
            'detail_from_batch' => config('students.monthly_report.detail_from_batch'),
            'reported_at' => now()->toIso8601String(),
            // A campus-limited user only gets their own campuses to pick from.
            'campuses' => Campus::query()->ordered()
                ->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
                ->get()->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all(),
            'tables' => $tables,
            'trend' => $this->trend($rows, $month, $activeCodes, $dropCodes, $transferredCodes, $parts),
            'by_month' => $this->monthlyFigures($allRows, $month, $config),
        ];
    }

    /** The students the user may see, with only the report's degrees. */
    private function students(): Collection
    {
        return Student::query()
            ->when($this->femaleOnly, fn ($q) => $q->where('gender', 'F'))
            ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('campus_id', $this->filters['campus_id']))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')))
            ->get(['id', 'batch_id', 'shift_id', 'major_id', 'class_group_id', 'current_year_level', 'current_semester', 'registered_at', 'paid_option_id', 'absent_option_id']);
    }

    /**
     * Students the chosen campuses lost to a campus outside them (Campus Transfer), as rows with status
     * Campus Move Out. The live counterpart of the extra lines a saved month has.
     */
    private function movedOut(array $facultyOf, array $activeCodes, ?array $previousActive): Collection
    {
        $view = MovedOutStudents::view($this->filters['campus_id'] ?? null, $this->campusIds);
        $lines = MovedOutStudents::lines()->filter(fn ($m) => $view !== null && in_array((int) $m->campus_id, $view, true)
            && ! MovedOutStudents::countedElsewhere($m, $view));
        if ($lines->isEmpty()) {
            return collect();
        }

        $ids = $lines->pluck('student_id')->unique()->all();
        // Now at a campus the signed-in user may not see, so without the model's campus limit.
        $students = DB::table('students')->whereIn('id', $ids)
            ->when($this->femaleOnly, fn ($q) => $q->where('gender', 'F'))
            ->when(MonthlyReport::degreeIds(), fn ($q, $degrees) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $degrees)->orWhereNull('degree_type_id')))
            ->get(['id', 'batch_id', 'major_id'])->keyBy('id');
        $records = $this->termRecords($ids);

        return $lines->filter(fn ($m) => isset($students[$m->student_id]))->map(fn ($m) => (object) [
            'status' => MovedOutStudents::STATUS,
            'batch' => $students[$m->student_id]->batch_id,
            'shift' => $m->shift_id,
            'faculty' => $facultyOf[$students[$m->student_id]->major_id] ?? null,
            'group' => $m->class_group_id,
            'year' => $m->year_level,
            'active' => false, 'drop' => true, 'in' => false, 'paid' => true, 'transfer' => false,
            'part' => MovedOutStudents::STATUS,
            'absent' => false, 'new' => false,
            'drop_year' => $m->year_level,
            'dropped_this_month' => isset($previousActive[$m->student_id]),
            // Only the semesters before the move were studied here to the end.
            'terms' => ($records[$m->student_id] ?? collect())
                ->filter(fn ($r) => in_array($r->status, $activeCodes, true) && [$r->year_level, $r->semester] < [$m->year_level, $m->semester])
                ->map(fn ($r) => "{$r->year_level}-{$r->semester}")->unique()->values()->all(),
        ])->values();
    }

    /** @return Collection<int, Collection> student id => term records */
    private function termRecords(array $ids): Collection
    {
        return collect(array_chunk($ids, 1000))
            ->flatMap(fn ($chunk) => DB::table('student_term_records')->whereIn('student_id', $chunk)->get(['id', 'student_id', 'year_level', 'semester', 'status']))
            ->groupBy('student_id');
    }

    /**
     * Rows of saved months limited exactly like the live list: the chosen campus, the user's campuses
     * (the live list gets these from CampusScope) and the report's degrees. Every saved-month figure on
     * this page goes through here so it is counted on the same students as the Monthly Report.
     */
    private function snapshotRows(array $snapshotIds): \Illuminate\Database\Query\Builder
    {
        return MovedOutStudents::once(DB::table('student_snapshot_rows'), MovedOutStudents::view($this->filters['campus_id'] ?? null, $this->campusIds))
            ->whereIn('student_snapshot_id', $snapshotIds)
            ->when($this->femaleOnly, fn ($q) => $q->where('gender', 'F'))
            ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('campus_id', $this->filters['campus_id']))
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('campus_id', $this->campusIds))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')));
    }

    /**
     * Every Monthly Report figure (Total, Active, Re-enrolled, Transferred, Unpaid, Paid, Move in, Drop,
     * Move out, Dropout, Deferred, Other, Absence) month by month, for the trend charts.
     *
     * Saved months before the selected one are counted by MonthlyReport itself, so they are the very
     * numbers on the Monthly Report page. The selected month is counted live from the same student rows
     * as the tables above, with the same rules; a test checks that a month counted live and the same
     * month saved give identical figures.
     *
     * @param  Collection  $all  every live row (batch students and other registrations)
     */
    private function monthlyFigures(Collection $all, CarbonImmutable $month, array $config, int $limit = 24): array
    {
        $snapshots = StudentSnapshot::query()->where('month', '<', $month->format('Y-m'))->orderByDesc('month')->limit($limit - 1)->get(['id', 'month'])->reverse()->values();
        $report = new MonthlyReport(array_filter(['campus_id' => $this->filters['campus_id'] ?? null]), $this->campusIds);

        // countRows gives one row per snapshot here (grouped by nothing else).
        $saved = collect($report->countRows($snapshots->pluck('id')->all(), []))->keyBy('student_snapshot_id');
        $empty = array_fill_keys(array_keys(MonthlyReport::METRICS), 0);

        $months = $snapshots->map(fn ($s) => [
            'month' => $s->month,
            'label' => MonthlyReport::label($s->month),
            'live' => false,
            'values' => $saved[$s->id][$this->femaleOnly ? 'female' : 'values'] ?? $empty,
        ])->values()->all();

        $in = fn ($r, $codes) => in_array($r->status, (array) $codes, true);
        $live = [
            'total' => $all->count(),
            'active' => $all->where('active', true)->count(),
            're_enrolled' => 0,
            // Same rule as the Monthly Report: an active student with the Transferred status or a transfer record.
            'transfer' => $all->where('active', true)->where('transfer', true)->count(),
            'unpaid' => $all->where('active', true)->where('paid', false)->count(),
            'paid' => $all->where('active', true)->where('paid', true)->count(),
            'campus_move_in' => 0,
            'drop' => $all->where('drop', true)->count(),
            'campus_move_out' => 0,
            'dropout' => 0,
            'deferred' => 0,
            'other' => 0,
            'absent' => $all->where('absent', true)->count(),
        ];
        foreach ((array) $config['term_statuses'] as $metric => $codes) {
            $live[$metric] = $all->filter(fn ($r) => $in($r, $codes))->count();
        }
        $live['other'] = $live['total'] - $live['active'] - $live['drop'];

        $months[] = ['month' => $month->format('Y-m'), 'label' => MonthlyReport::label($month->format('Y-m')), 'live' => true, 'values' => array_merge($empty, $live)];

        return ['metrics' => MonthlyReport::metricList(), 'months' => $months];
    }

    /** @return array<int, int|null> student id => batch id, for students active in a saved month */
    private function activeInSnapshot(int $snapshotId, array $activeCodes): array
    {
        return $this->snapshotRows([$snapshotId])
            ->whereIn('term_status', $activeCodes ?: ['__none__'])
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

    /**
     * Which column of "Active & drop by batch" a student falls in. Each student is in exactly one, so the
     * parts add up to the Active and Drop totals:
     *  - Re-enrolled and Campus move in by their semester status;
     *  - Transferred = semester status Transferred, or another active student with a transfer record
     *    (same rule as the Monthly Report's "Transferred in");
     *  - Studying = every other active student (Active, Unpaid);
     *  - Move out, Deferred, Dropout by their semester status.
     */
    private function part(?string $status, bool $isActive, bool $isDrop, bool $hasTransfer, array $transferredCodes, array $parts): ?string
    {
        $is = fn (string $key) => in_array($status, (array) ($parts[$key] ?? [$key]), true);

        if ($isActive) {
            return match (true) {
                $is('re_enrolled') => 're_enrolled',
                $is('campus_move_in') => 'campus_move_in',
                in_array($status, $transferredCodes, true) || $hasTransfer => 'transferred',
                default => 'studying',
            };
        }
        if ($isDrop) {
            foreach (['campus_move_out', 'deferred', 'dropout'] as $key) {
                if ($is($key)) {
                    return $key;
                }
            }

            return 'other_drop'; // a drop code added to config without its own column
        }

        return null;
    }

    /**
     * Management's summary: every batch's students this month, Active (with how they came in) against
     * Drop (with how they left), and the share of each.
     */
    private function movementTable(Collection $batches, Collection $byBatch, callable $yearOf): array
    {
        $activeParts = ['studying', 're_enrolled', 'transferred', 'campus_move_in'];
        $dropParts = ['campus_move_out', 'deferred', 'dropout', 'other_drop'];

        $rows = $batches->map(function (Batch $b) use ($byBatch, $yearOf, $activeParts, $dropParts) {
            $counts = ($byBatch[$b->id] ?? collect())->countBy('part');
            $active = array_map(fn ($p) => $counts[$p] ?? 0, $activeParts);
            $drop = array_map(fn ($p) => $counts[$p] ?? 0, array_slice($dropParts, 0, 3));
            $dropTotal = array_sum($drop) + ($counts['other_drop'] ?? 0);
            $all = array_sum($active) + $dropTotal;

            return ['label' => $this->batchLabel($b), 'year' => $yearOf($b->id), 'values' => [
                ...$active, array_sum($active), ...$drop, $dropTotal, $all, $this->pct(array_sum($active), $all), $this->pct($dropTotal, $all),
            ]];
        })->values()->all();

        $table = $this->table('Active & drop by batch', 'navy', [
            'Studying', 'Re-enrolled', 'Transferred', 'Move in', 'Total',
            'Move out', 'Deferred', 'Dropout', 'Total',
            'All', '% Active', '% Drop',
        ], $rows, percentColumns: [10, 11]);
        $table = $this->withPercentTotals($table, all: 9, active: 4, drop: 8, activePct: 10, dropPct: 11);
        // Grouped header above the columns, and which columns are subtotals (highlighted).
        $table['groups'] = [
            ['label' => 'Active (studying this month)', 'span' => 5, 'tone' => 'green'],
            ['label' => 'Drop (left this month or before)', 'span' => 4, 'tone' => 'maroon'],
            ['label' => 'Batch', 'span' => 3, 'tone' => 'navy'],
        ];
        $table['highlight'] = [4, 8, 9];

        return $table;
    }

    /**
     * The batch summary compared with the last saved month before the selected one: Active, Came in
     * (re-enrolled + transferred + move in) and Drop, each as before / now / change. The selected month is
     * read live like the rest of the sheet; the earlier month comes from its saved snapshot, counted with
     * the same rules (part()), so the two sides are comparable.
     */
    private function compareTable(Collection $rows, ?StudentSnapshot $previous, CarbonImmutable $month, array $activeCodes, array $dropCodes, array $transferredCodes, array $parts): array
    {
        $before = $previous ? $this->partsInSnapshot($previous->id, $activeCodes, $dropCodes, $transferredCodes, $parts) : collect();
        $now = $rows->groupBy('batch')->map(fn ($mine) => $mine->countBy('part'));
        $cameIn = ['re_enrolled', 'transferred', 'campus_move_in'];
        $sum = fn ($counts, array $keys) => array_sum(array_map(fn ($k) => $counts[$k] ?? 0, $keys));
        $groups = [
            'active' => ['studying', ...$cameIn],
            'came_in' => $cameIn,
            'drop' => ['campus_move_out', 'deferred', 'dropout', 'other_drop'],
        ];

        // Batches of either month, so a batch that has no students left still shows what it lost.
        $batchIds = collect([...$rows->pluck('batch')->all(), ...$before->keys()->all()])->filter()->unique()->map(fn ($id) => (object) ['batch' => $id]);
        $prevLabel = $previous ? strtoupper(CarbonImmutable::createFromFormat('!Y-m', $previous->month)->format('M Y')) : 'Last month';
        $nowLabel = strtoupper($month->format('M Y'));

        $tableRows = $this->batches($batchIds)->map(function (Batch $b) use ($before, $now, $groups, $sum, $previous) {
            $values = [];
            foreach ($groups as $keys) {
                $a = $previous ? $sum($before[$b->id] ?? [], $keys) : null;
                $n = $sum($now[$b->id] ?? [], $keys);
                array_push($values, $a, $n, $a === null ? null : $n - $a);
            }

            return ['label' => $this->batchLabel($b), 'year' => null, 'values' => $values];
        })->values()->all();

        $table = $this->table("Compared with the month before ({$prevLabel} → {$nowLabel})", 'navy',
            array_merge(...array_fill(0, 3, [$prevLabel, $nowLabel, 'Change'])), $tableRows);
        $table['groups'] = [
            ['label' => 'Active', 'span' => 3, 'tone' => 'green'],
            ['label' => 'Came in (re-enrolled, transferred, move in)', 'span' => 3, 'tone' => 'darkgreen'],
            ['label' => 'Drop (move out, deferred, dropout)', 'span' => 3, 'tone' => 'maroon'],
        ];
        $table['change_columns'] = [2, 5, 8];
        // For Drop, a rise is bad news; the page colours it red instead of green.
        $table['inverse_columns'] = [8];

        return $table;
    }

    /** @return Collection<int, Collection> batch id => counts per part(), for one saved month */
    private function partsInSnapshot(int $snapshotId, array $activeCodes, array $dropCodes, array $transferredCodes, array $parts): Collection
    {
        return $this->snapshotRows([$snapshotId])
            ->whereIn('term_status', [...$activeCodes, ...$dropCodes] ?: ['__none__'])
            ->get(['batch_id', 'term_status', 'is_transfer'])
            ->groupBy('batch_id')
            ->map(fn ($mine) => $mine->countBy(fn ($r) => $this->part(
                $r->term_status, in_array($r->term_status, $activeCodes, true), in_array($r->term_status, $dropCodes, true), (bool) $r->is_transfer, $transferredCodes, $parts,
            )));
    }

    /**
     * Active / Came in / Drop per batch for the last saved months up to the selected one, for the trend
     * chart. Saved months come from their snapshots (one grouped query); the selected month is always the
     * live figures, the same as the tables, so its point matches the sheet.
     *
     * @return array{months: list<array{month: string, label: string, live: bool, batches: array<int|string, array{active: int, came_in: int, drop: int}>}>, batches: list<array{id: int, label: string}>}
     */
    private function trend(Collection $rows, CarbonImmutable $month, array $activeCodes, array $dropCodes, array $transferredCodes, array $parts, int $limit = 12): array
    {
        $snapshots = StudentSnapshot::query()->where('month', '<', $month->format('Y-m'))->orderByDesc('month')->limit($limit - 1)->get(['id', 'month'])->reverse()->values();
        $counted = $this->snapshotRows($snapshots->pluck('id')->all() ?: [0])
            ->whereIn('term_status', [...$activeCodes, ...$dropCodes] ?: ['__none__'])
            ->groupBy('student_snapshot_id', 'batch_id', 'term_status', 'is_transfer')
            ->selectRaw('student_snapshot_id, batch_id, term_status, is_transfer, count(*) as n')
            ->get();

        // part() → the three trend figures.
        $figures = function (iterable $partCounts) {
            $out = ['active' => 0, 'came_in' => 0, 'drop' => 0];
            foreach ($partCounts as $part => $n) {
                if (in_array($part, ['studying', 're_enrolled', 'transferred', 'campus_move_in'], true)) {
                    $out['active'] += $n;
                }
                if (in_array($part, ['re_enrolled', 'transferred', 'campus_move_in'], true)) {
                    $out['came_in'] += $n;
                }
                if (in_array($part, ['campus_move_out', 'deferred', 'dropout', 'other_drop'], true)) {
                    $out['drop'] += $n;
                }
            }

            return $out;
        };

        $months = $snapshots->map(function ($snap) use ($counted, $figures, $activeCodes, $dropCodes, $transferredCodes, $parts) {
            $batches = $counted->where('student_snapshot_id', $snap->id)->groupBy(fn ($r) => (int) $r->batch_id)->map(function ($mine) use ($figures, $activeCodes, $dropCodes, $transferredCodes, $parts) {
                $partCounts = [];
                foreach ($mine as $r) {
                    $p = $this->part($r->term_status, in_array($r->term_status, $activeCodes, true), in_array($r->term_status, $dropCodes, true), (bool) $r->is_transfer, $transferredCodes, $parts);
                    $partCounts[$p] = ($partCounts[$p] ?? 0) + (int) $r->n;
                }

                return $figures($partCounts);
            });

            return ['month' => $snap->month, 'label' => CarbonImmutable::createFromFormat('!Y-m', $snap->month)->format('M Y'), 'live' => false, 'batches' => $batches->all()];
        })->values()->all();

        $months[] = [
            'month' => $month->format('Y-m'),
            'label' => $month->format('M Y'),
            'live' => true,
            'batches' => $rows->groupBy(fn ($r) => (int) $r->batch)->map(fn ($mine) => $figures($mine->countBy('part')))->all(),
        ];

        $ids = collect($months)->flatMap(fn ($m) => array_keys($m['batches']))->filter()->unique()->map(fn ($id) => (object) ['batch' => $id]);

        return [
            'months' => $months,
            'batches' => $this->batches($ids)->map(fn (Batch $b) => ['id' => $b->id, 'label' => $this->batchLabel($b)])->all(),
        ];
    }

    /** Percent columns of a total row worked out from the summed counts, not by adding percentages. */
    private function withPercentTotals(array $table, int $all, int $active, int $drop, int $activePct, int $dropPct): array
    {
        if ($table['total'] !== null) {
            $table['total'][$activePct] = $this->pct($table['total'][$active], $table['total'][$all]);
            $table['total'][$dropPct] = $this->pct($table['total'][$drop], $table['total'][$all]);
        }

        return $table;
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
