<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Shift;
use App\Models\StudentSnapshot;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The one-page "Monthly Summary Report" for management: the registrar's summary tables from one saved month,
 * with the movements counted against the saved month before it.
 *
 * Built from saved months only and with the Student Report's counting (StudentReport::movements), so the two
 * reports agree. Every table is a title, column headings and rows, which the page and the Excel both print.
 *
 * With no campus chosen there is one sheet for each campus that has students, then one for all campuses
 * together. With a campus chosen there is only its sheet.
 *
 *  - A batch with nobody studying this month or last month is not running: it is left off the whole sheet,
 *    totals too, even when it still has retake or "other" records.
 *  - Current: studying this month (Unpaid included).
 *  - New / New drop: this month's movements. Graduated is not a drop here, as on the registrar's sample.
 *  - Dropped to date: everyone whose current semester has a drop status.
 *  - Drop % = dropped ÷ (current + dropped), as on every report.
 */
class ManagementSummary
{
    private const NEW = ['transferred' => 'Transferred', 're_enrolled' => 'Re-enrolled', 'campus_move_in' => 'Campus move in'];

    private const LEFT = ['campus_move_out' => 'Campus move out', 'deferred' => 'Deferred', 'dropout' => 'Dropout'];

    /** @var array<int, string> id => name, in the office's order */
    private array $shifts = [];

    /** @var array<int, string> id => code, newest first */
    private array $batches = [];

    /**
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private ?string $month, private ?int $campusId, private ?array $campusIds) {}

    public function toArray(): array
    {
        $saved = StudentSnapshot::query()->orderByDesc('month')->get(['id', 'month']);
        $target = $this->month === null ? $saved->first() : $saved->firstWhere('month', $this->month);
        $months = $saved->map(fn ($s) => ['month' => $s->month, 'label' => MonthlyReport::label($s->month)])->all();
        $campuses = Campus::query()->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->ordered()->get()->mapWithKeys(fn (Campus $c) => [$c->id => $c->name_en])->all();
        $options = collect($campuses)->map(fn ($label, $id) => ['id' => $id, 'label' => $label])->values()->all();

        if (! $target) {
            return ['month' => null, 'months' => $months, 'campuses' => $options];
        }

        $previous = $saved->where('month', '<', $target->month)->take(2)->values();
        $all = $this->rows($target->id);
        $last = $previous->get(0) ? $this->rows($previous->get(0)->id) : null;
        $earlier = $previous->get(1) ? $this->rows($previous->get(1)->id) : null;

        // Last month counts too, so a batch whose last students left this month still shows them leaving.
        $running = $this->active($all->concat($last ?? []))->pluck('batch_id')->unique()->flip();
        $keep = fn (?Collection $rows) => $rows?->filter(fn ($r) => $r->batch_id === null || $running->has($r->batch_id))->values();
        [$all, $last, $earlier] = [$keep($all), $keep($last), $keep($earlier)];

        $this->shifts = Shift::query()->ordered()->get()->mapWithKeys(fn (Shift $s) => [$s->id => $s->name_en])->all();
        $this->batches = Batch::query()->get()
            ->sortByDesc(fn (Batch $b) => [strlen((string) ($b->code ?: $b->name_en)), $b->code ?: $b->name_en])
            ->mapWithKeys(fn (Batch $b) => [$b->id => $b->code ?: $b->name_en])->all();

        $sheet = fn (?int $campus) => $this->sheet($campus, $campuses, $all, $last, $earlier);
        if ($this->campusId !== null) {
            $sheets = [$sheet($this->campusId)];
        } else {
            $withStudents = $all->concat($last ?? [])->pluck('campus_id')->map(fn ($id) => (int) $id)->unique()->all();
            $sheets = array_map($sheet, array_values(array_intersect(array_keys($campuses), $withStudents)));
            // A user of one campus has nothing to add up.
            if (count($campuses) > 1) {
                $sheets[] = $sheet(null);
            }
        }

        return [
            'month' => $target->month,
            'month_label' => MonthlyReport::label($target->month),
            'previous_label' => $previous->get(0) ? MonthlyReport::label($previous->get(0)->month) : null,
            'months' => $months,
            'campuses' => $options,
            'reported_at' => now()->toIso8601String(),
            'sheets' => $sheets,
        ];
    }

    /** One page: the figures of one campus, or (null) of all the user's campuses together. */
    private function sheet(?int $campus, array $campuses, Collection $all, ?Collection $last, ?Collection $earlier): array
    {
        $view = MovedOutStudents::view($campus, $this->campusIds);
        $rows = $this->withMoves($this->inView($all, $view), $last);
        $beforeRows = $last === null ? null : $this->withMoves($this->inView($last, $view), $earlier);
        // A campus asked for on its own shows the total of all campuses under its current students.
        $everyCampus = $this->campusId !== null && count($campuses) > 1
            ? $this->withMoves($this->inView($all, $this->campusIds), $last)
            : null;

        $compared = fn (callable $count, bool $movement = false) => [
            'current' => $movement && $last === null ? null : $count($rows),
            'previous' => $beforeRows === null || ($movement && $earlier === null) ? null : $count($beforeRows),
        ];

        return [
            'campus_label' => $campus === null ? 'All campuses' : ($campuses[$campus] ?? '—'),
            'headline' => [
                ['label' => 'Current students', 'inverse' => false, ...$compared(fn ($r) => $this->active($r)->count())],
                ['label' => 'Paid', 'inverse' => false, ...$compared(fn ($r) => $this->active($r)->count() - $this->unpaid($r)->count())],
                ['label' => 'Unpaid', 'inverse' => true, ...$compared(fn ($r) => $this->unpaid($r)->count())],
                ['label' => 'New this month', 'inverse' => false, ...$compared(fn ($r) => $this->moved($r, self::NEW)->count(), true)],
                ['label' => 'New drop this month', 'inverse' => true, ...$compared(fn ($r) => $this->moved($r, self::LEFT)->count(), true)],
            ],
            'tables' => [
                'current' => $this->byBatch('Current students', $this->active($rows), $everyCampus === null ? null : $this->active($everyCampus)),
                'movement_year' => $this->movements('Increase & decrease by year', $rows, $last !== null, 'year_level', $this->years($rows)),
                'movement_shift' => $this->movements('Increase & decrease by shift', $rows, $last !== null, 'shift_id', $this->shifts),
                'dropped_batch' => $this->byBatch('Dropped students to date, by batch', $this->dropped($rows), null),
                'dropped_status' => $this->droppedByStatus($rows),
                'statistics' => $this->statistics($rows),
                'campuses' => $campus === null && count($campuses) > 1 ? $this->campusTable($campuses, $all, $last) : null,
            ],
        ];
    }

    /** One saved month, limited to the user's campuses and the report's degrees. */
    private function rows(int $snapshotId): Collection
    {
        return DB::table('student_snapshot_rows')
            ->where('student_snapshot_id', $snapshotId)
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('campus_id', $this->campusIds))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')))
            ->get(['student_code', 'campus_id', 'moved_to_campus_id', 'major_id', 'shift_id', 'batch_id', 'year_level', 'term_status', 'is_transfer']);
    }

    /** The rows counted in figures about these campuses: a student who moved between two of them counts once. */
    private function inView(Collection $rows, ?array $view): Collection
    {
        return $rows->filter(fn ($r) => ($view === null || in_array((int) $r->campus_id, $view, true)) && ! MovedOutStudents::countedElsewhere($r, $view))->values();
    }

    /** Adds to each row what it did since the month before (New and drop rows of the Student Report). */
    private function withMoves(Collection $rows, ?Collection $before): Collection
    {
        $byKey = $before?->keyBy(fn ($r) => StudentReport::registrationKey($r));

        return $rows->map(function (object $row) use ($byKey) {
            $row = clone $row;
            $row->moves = $byKey === null ? [] : StudentReport::movements($row, $byKey->get(StudentReport::registrationKey($row)));

            return $row;
        });
    }

    private function active(Collection $rows): Collection
    {
        return $rows->whereIn('term_status', (array) config('students.monthly_report.active'));
    }

    private function unpaid(Collection $rows): Collection
    {
        return $this->active($rows)->whereIn('term_status', (array) config('students.monthly_report.unpaid'));
    }

    private function dropped(Collection $rows): Collection
    {
        return $rows->whereIn('term_status', (array) config('students.monthly_report.drop'));
    }

    /** @param  array<string, string>  $kinds  movement key => label */
    private function moved(Collection $rows, array $kinds): Collection
    {
        return $rows->filter(fn ($r) => array_intersect($r->moves, array_keys($kinds)) !== []);
    }

    /** Year I to IV always, higher years only when someone is in them. */
    private function years(Collection $rows): array
    {
        $max = max(4, (int) $rows->max('year_level'));

        return array_combine(range(1, $max), array_map(fn ($y) => "Y{$y}", range(1, $max)));
    }

    /** One count per column, then the total (which also holds rows with no value for the column). */
    private function spread(Collection $rows, string $field, array $columns): array
    {
        return [...array_map(fn ($id) => $rows->where($field, $id)->count(), array_keys($columns)), $rows->count()];
    }

    private static function line(array $cells, string $kind = 'plain'): array
    {
        return ['cells' => $cells, 'kind' => $kind];
    }

    /** Share of the total under each column, as text ("34%"). */
    private static function shares(array $counts): array
    {
        $total = end($counts);

        return array_map(fn ($n) => self::percent($n, $total), $counts);
    }

    private static function percent(int $part, int $whole): string
    {
        return $whole === 0 ? '—' : round($part / $whole * 100).'%';
    }

    /** Batch and study year against shift. Batches before "detail_from_batch" share one row. */
    private function byBatch(string $title, Collection $rows, ?Collection $everyCampus): array
    {
        $number = fn (?string $code) => (int) preg_replace('/\D/', '', (string) $code);
        $from = $number(config('students.monthly_report.detail_from_batch'));
        $detail = array_filter($this->batches, fn ($code) => $number($code) === 0 || $number($code) >= $from);

        $lines = [];
        // Oldest first, as on the registrar's sheet.
        foreach (array_reverse($detail, true) as $id => $code) {
            $mine = $rows->where('batch_id', $id);
            if ($mine->isEmpty()) {
                continue;
            }
            $year = $mine->whereNotNull('year_level')->countBy('year_level')->sortDesc()->keys()->first();
            $lines[] = self::line([$code, $year === null ? '—' : "Y{$year}", ...$this->spread($mine, 'shift_id', $this->shifts)]);
        }
        $rest = $rows->whereNotIn('batch_id', array_keys($detail));
        if ($rest->isNotEmpty()) {
            array_unshift($lines, self::line(['Earlier', '—', ...$this->spread($rest, 'shift_id', $this->shifts)]));
        }

        $total = $this->spread($rows, 'shift_id', $this->shifts);
        $lines[] = self::line(['Total', '', ...$total], 'total');
        $lines[] = self::line(['', '', ...self::shares($total)], 'percent');
        if ($everyCampus !== null) {
            $lines[] = self::line(['All campuses', '', ...$this->spread($everyCampus, 'shift_id', $this->shifts)], 'total');
        }

        return ['title' => $title, 'columns' => ['Batch', 'Year', ...array_values($this->shifts), 'Total'], 'rows' => $lines];
    }

    private function movements(string $title, Collection $rows, bool $known, string $field, array $columns): array
    {
        $values = fn (array $kinds) => $known
            ? $this->spread($this->moved($rows, $kinds), $field, $columns)
            : array_fill(0, count($columns) + 1, null);
        $each = fn (array $kinds) => array_map(fn ($key) => self::line([$kinds[$key], ...$values([$key => ''])]), array_keys($kinds));

        return [
            'title' => $title,
            'columns' => ['Type', ...array_values($columns), 'Total'],
            'rows' => [
                ...$each(self::NEW),
                self::line(['New', ...$values(self::NEW)], 'new'),
                ...$each(self::LEFT),
                self::line(['New drop', ...$values(self::LEFT)], 'drop'),
            ],
        ];
    }

    private function droppedByStatus(Collection $rows): array
    {
        $dropped = $this->dropped($rows);
        $total = $this->spread($dropped, 'shift_id', $this->shifts);

        return [
            'title' => 'Dropped students to date, by type',
            'columns' => ['Type', ...array_values($this->shifts), 'Total'],
            'rows' => [
                ...array_map(fn ($key) => self::line([self::LEFT[$key] ?? $key, ...$this->spread($dropped->where('term_status', $key), 'shift_id', $this->shifts)]), (array) config('students.monthly_report.drop')),
                self::line(['Total', ...$total], 'total'),
                self::line(['', ...self::shares($total)], 'percent'),
            ],
        ];
    }

    /** Every batch: how many registered, left, came in from elsewhere, and study now. */
    private function statistics(Collection $rows): array
    {
        $in = fn (Collection $mine) => $this->active($mine)
            ->filter(fn ($r) => $r->is_transfer || array_key_exists($r->term_status, self::NEW))->count();
        $line = function (string $label, Collection $mine, string $kind = 'plain') use ($in) {
            $current = $this->active($mine)->count();
            $out = $this->dropped($mine)->count();

            return self::line([$label, $mine->count(), $out, $in($mine), $current, self::percent($current, $mine->count()), self::percent($out, $current + $out)], $kind);
        };

        $lines = [];
        foreach (array_reverse($this->batches, true) as $id => $code) {
            $mine = $rows->where('batch_id', $id);
            if ($mine->isNotEmpty()) {
                $lines[] = $line($code, $mine);
            }
        }

        return [
            'title' => 'Current statistics',
            'columns' => ['Batch', 'All', 'Out', 'In', 'Current', '% Active', '% Drop'],
            'rows' => [...$lines, $line('Total', $rows, 'total')],
        ];
    }

    /** Each campus on its own figures (so the campuses can add up to more than all campuses together). */
    private function campusTable(array $campuses, Collection $all, ?Collection $last): array
    {
        $lines = [];
        foreach ($campuses as $id => $name) {
            $mine = $this->withMoves($this->inView($all, [$id]), $last);
            $before = $last === null ? null : $this->active($this->inView($last, [$id]))->count();
            $current = $this->active($mine)->count();
            $out = $this->dropped($mine)->count();
            if ($mine->isEmpty() && ! $before) {
                continue;
            }
            $lines[] = self::line([
                $name, $current, $before, $before === null ? null : $current - $before, $this->unpaid($mine)->count(),
                $last === null ? null : $this->moved($mine, self::NEW)->count(),
                $last === null ? null : $this->moved($mine, self::LEFT)->count(),
                self::percent($out, $current + $out),
            ]);
        }

        return [
            'title' => 'By campus',
            'columns' => ['Campus', 'Current', 'Last month', 'Change', 'Unpaid', 'New', 'New drop', '% Drop'],
            'rows' => $lines,
        ];
    }
}
