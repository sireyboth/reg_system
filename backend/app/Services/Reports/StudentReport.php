<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\StudentSnapshot;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The registrar's "Student Report": one saved month against the saved month before it, summed by campus,
 * by batch inside each campus, and by batch over all campuses.
 *
 * Built only from saved months (MonthlySnapshotTaker), so a signed report does not change when the main
 * list is edited later. Bachelor and Associate only, like the Monthly Report.
 *
 *  - Active / Unpaid: the current semester status, same codes as the Monthly Report.
 *  - New rows count actual students (registrar chose this 2026-12-26): active this month but not active at
 *    that campus in the month before. Each is in exactly one row: Re-enrolled, Campus move in, Transferred,
 *    Unpaid or Active. So "New total" is NOT the change in Active: students who left are not subtracted.
 *  - Drop-out rows: students who were on last month's list without a leaving status and have one now.
 *  - Optional: students whose current semester status is Add Subject, Retake Subject or Other.
 *
 * New and drop-out figures need the month before; without it they are null, never "everyone is new".
 */
class StudentReport
{
    /** Row key => [label, kind, a rise is bad news]. Kinds: plain, sub (indented), total. */
    public const ROWS = [
        'active' => ['Active', 'plain', false],
        'not_unpaid' => ['Active, not unpaid', 'sub', false],
        'unpaid' => ['Unpaid (within active)', 'plain', true],
        'new_active' => ['New: Active this month', 'sub', false],
        'new_unpaid' => ['New: Unpaid this month', 'sub', true],
        'transferred' => ['Transferred', 'plain', false],
        're_enrolled' => ['Re-enrolled', 'plain', false],
        'campus_move_in' => ['Campus move in', 'plain', false],
        'new_total' => ['New total', 'total', false],
        'campus_move_out' => ['Campus move out', 'plain', true],
        'deferred' => ['Deferred', 'plain', true],
        'dropout' => ['Dropout', 'plain', true],
        'graduated' => ['Graduated', 'plain', false],
        'left_total' => ['Drop-out total', 'total', true],
    ];

    /** Semester statuses of the "Optional (this month)" table: code => label. */
    public const OPTIONAL = ['add_subject' => 'Add Subject', 'retake_subject' => 'Retake Subject', 'other' => 'Other'];

    private const NEW_ROWS = ['new_active', 'new_unpaid', 'transferred', 're_enrolled', 'campus_move_in', 'new_total'];

    private const LEFT_ROWS = ['campus_move_out', 'deferred', 'dropout', 'graduated', 'left_total'];

    /** @param  list<int>|null  $campusIds  the user's campuses; null = every campus */
    public function __construct(private ?string $month, private ?array $campusIds) {}

    public function toArray(): array
    {
        $saved = StudentSnapshot::query()->orderByDesc('month')->get(['id', 'month']);
        $target = $this->month === null ? $saved->first() : $saved->firstWhere('month', $this->month);
        $months = $saved->map(fn ($s) => ['month' => $s->month, 'label' => MonthlyReport::label($s->month)])->all();

        if (! $target) {
            return ['month' => null, 'months' => $months];
        }

        // The month before, and the one before that (needed for last month's own New and Drop-out rows).
        [$previous, $earlier] = $saved->where('month', '<', $target->month)->take(2)->values()->pad(2, null)->all();

        $rows = $this->rows($target);
        $previousRows = $previous ? $this->rows($previous) : null;
        $earlierRows = $earlier ? $this->rows($earlier) : null;

        $now = $this->count($rows, $previousRows);
        $before = $previousRows === null ? null : $this->count($previousRows, $earlierRows);

        $campuses = $this->campuses($now, $before);
        $batches = $this->batches($now, $before);

        // One column pair: the figures of the students matching $where, this month and last month.
        $group = fn (string $label, ?int $campus, int|null|false $batch) => [
            'label' => $label,
            'current' => $this->sum($now, $campus, $batch),
            'previous' => $before === null ? null : $this->sum($before, $campus, $batch),
        ];

        return [
            'month' => $target->month,
            'month_label' => MonthlyReport::label($target->month),
            'previous_label' => $previous ? MonthlyReport::label($previous->month) : null,
            'months' => $months,
            'campus_codes' => $campuses->map(fn (Campus $c) => $c->code ?: MajorDetailReport::initials($c->name_en))->all(),
            'reported_at' => now()->toIso8601String(),
            'rows' => collect(self::ROWS)->map(fn ($r, $key) => ['key' => $key, 'label' => $r[0], 'kind' => $r[1], 'inverse' => $r[2]])->values()->all(),
            'sections' => [
                ['title' => 'Summary by campus', 'groups' => [
                    ...$campuses->map(fn (Campus $c) => $group($c->name_en, $c->id, false))->all(),
                    $group('All campuses', null, false),
                ]],
                ...$campuses->map(fn (Campus $c) => [
                    'title' => $c->name_en,
                    'groups' => $batches->map(fn ($b) => $group($b['label'], $c->id, $b['id']))->all(),
                ])->all(),
                [
                    'title' => 'Summary by batch ('.($campuses->count() > 1 ? 'all campuses' : $campuses->pluck('name_en')->implode('')).')',
                    'groups' => $batches->map(fn ($b) => $group($b['label'], null, $b['id']))->all(),
                ],
            ],
            'optional' => $this->optional($rows, $campuses),
        ];
    }

    /** The rows of one saved month the user may see, with only the report's degrees. */
    private function rows(StudentSnapshot $snapshot): Collection
    {
        return DB::table('student_snapshot_rows')
            ->where('student_snapshot_id', $snapshot->id)
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('campus_id', $this->campusIds))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')))
            ->get(['student_code', 'campus_id', 'moved_to_campus_id', 'major_id', 'batch_id', 'term_status', 'is_transfer']);
    }

    /** A registration at a campus: moving campus makes the student new (and countable) at the new one. */
    public static function registrationKey(object $row): string
    {
        return "{$row->campus_id}|{$row->student_code}|{$row->major_id}|{$row->batch_id}";
    }

    /**
     * The New and Drop-out rows one registration counts in this month. Shared with the dashboard
     * (StudentDashboard), so the screen and the exported sheet always agree.
     *
     * @param  object|null  $last  the same registration in the month before; null = it was not there
     * @return list<string> row keys of ROWS, without the totals
     */
    public static function movements(object $row, ?object $last): array
    {
        $config = config('students.monthly_report');
        $active = (array) $config['active'];
        $left = (array) $config['left'];
        $rows = [];

        if (in_array($row->term_status, $active, true) && ! in_array($last?->term_status, $active, true)) {
            $rows[] = match (true) {
                $row->term_status === 're_enrolled' => 're_enrolled',
                $row->term_status === 'campus_move_in' => 'campus_move_in',
                in_array($row->term_status, (array) $config['transferred'], true) || $row->is_transfer => 'transferred',
                in_array($row->term_status, (array) $config['unpaid'], true) => 'new_unpaid',
                default => 'new_active',
            };
        }
        // Someone first seen already dropped (old history just imported) did not leave this month.
        if ($last && in_array($row->term_status, $left, true) && ! in_array($last->term_status, $left, true)) {
            $rows[] = $row->term_status;
        }

        return $rows;
    }

    /**
     * Every figure of one month per campus and batch.
     *
     * @param  Collection|null  $before  the saved month before; null = New and Drop-out rows are unknown
     * @return list<array{campus: int|null, batch: int|null, campus_only: bool, values: array<string, int|null>}>
     *                                                                                                           campus_only: Move Out of students counted at their new campus in the totals (MovedOutStudents)
     */
    private function count(Collection $rows, ?Collection $before): array
    {
        $config = config('students.monthly_report');
        $active = (array) $config['active'];
        $unpaid = (array) $config['unpaid'];
        $beforeByKey = $before?->keyBy(fn ($r) => self::registrationKey($r));

        $cells = [];
        foreach ($rows as $r) {
            $campusOnly = MovedOutStudents::countedElsewhere($r, $this->campusIds);
            $cell = "{$r->campus_id}:{$r->batch_id}:".(int) $campusOnly;
            if (! isset($cells[$cell])) {
                $values = array_fill_keys(array_keys(self::ROWS), 0);
                if ($before === null) {
                    $values = [...$values, ...array_fill_keys([...self::NEW_ROWS, ...self::LEFT_ROWS], null)];
                }
                $cells[$cell] = [
                    'campus' => $r->campus_id === null ? null : (int) $r->campus_id,
                    'batch' => $r->batch_id === null ? null : (int) $r->batch_id,
                    'campus_only' => $campusOnly,
                    'values' => $values,
                ];
            }
            $v = &$cells[$cell]['values'];

            $isActive = in_array($r->term_status, $active, true);
            $isUnpaid = $isActive && in_array($r->term_status, $unpaid, true);
            if ($isActive) {
                $v['active']++;
                $v[$isUnpaid ? 'unpaid' : 'not_unpaid']++;
            }

            if ($beforeByKey !== null) {
                foreach (self::movements($r, $beforeByKey->get(self::registrationKey($r))) as $part) {
                    if (isset($v[$part])) {
                        $v[$part]++;
                    }
                    $v[in_array($part, self::NEW_ROWS, true) ? 'new_total' : 'left_total']++;
                }
            }
            unset($v);
        }

        return array_values($cells);
    }

    /** Totals of the cells of a campus (null = all) and a batch (false = all, null = no batch). */
    private function sum(array $cells, ?int $campus, int|null|false $batch): array
    {
        // Start from null when the month before is missing, so "unknown" is not shown as 0.
        $unknown = isset($cells[0]) && $cells[0]['values']['new_total'] === null;
        $total = array_fill_keys(array_keys(self::ROWS), 0);
        if ($unknown) {
            $total = [...$total, ...array_fill_keys([...self::NEW_ROWS, ...self::LEFT_ROWS], null)];
        }

        foreach ($cells as $cell) {
            if (($campus === null ? $cell['campus_only'] : $cell['campus'] !== $campus) || ($batch !== false && $cell['batch'] !== $batch)) {
                continue;
            }
            foreach ($cell['values'] as $key => $n) {
                if ($n !== null) {
                    $total[$key] += $n;
                }
            }
        }

        return $total;
    }

    /** Cells with something to show: a batch or campus with only finished students gets no column. */
    private function used(array $now, ?array $before): Collection
    {
        return collect([...$now, ...($before ?? [])])
            ->filter(fn ($c) => $c['values']['active'] || $c['values']['new_total'] || $c['values']['left_total']);
    }

    private function campuses(array $now, ?array $before): Collection
    {
        // Optional-only campuses (e.g. just retakes) still belong on the report's Optional table, but get no block.
        $ids = $this->used($now, $before)->pluck('campus')->filter()->unique()->all();

        return Campus::query()->ordered()->whereIn('id', $ids)->get();
    }

    /** Newest batch first (B24, B23 ...), students without a batch last. */
    private function batches(array $now, ?array $before): Collection
    {
        $used = $this->used($now, $before)->pluck('batch');
        $batches = Batch::query()->whereIn('id', $used->filter()->unique()->all())->get()
            ->sortByDesc(fn (Batch $b) => [strlen((string) ($b->code ?: $b->name_en)), $b->code ?: $b->name_en])
            ->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?: $b->name_en])
            ->values();

        return $used->contains(null) ? $batches->push(['id' => null, 'label' => 'No batch']) : $batches;
    }

    private function optional(Collection $rows, Collection $campuses): array
    {
        $codes = array_keys(self::OPTIONAL);
        $values = fn (Collection $mine) => array_map(fn ($code) => $mine->where('term_status', $code)->count(), $codes);

        return [
            'columns' => array_values(self::OPTIONAL),
            'rows' => [
                ...$campuses->map(fn (Campus $c) => ['label' => $c->name_en, 'values' => $values($rows->where('campus_id', $c->id))])->all(),
                ['label' => 'Total', 'values' => $values($rows)],
            ],
        ];
    }
}
