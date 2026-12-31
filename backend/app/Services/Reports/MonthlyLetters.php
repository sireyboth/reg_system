<?php

namespace App\Services\Reports;

use App\Models\ActivityLog;
use App\Models\Campus;
use App\Models\Letter;
use App\Models\LookupOption;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * The monthly Certificate Letters report, counted from the Outgoing Letters register (one letter = 1 document,
 * a copy the same as an original). The page,
 * the print page and the Excel file all read this, so they show the same numbers. Months are Cambodian months.
 *
 *  - Documents ("taken"): the number was taken in the month (created_at, like the register's monthly Excel);
 *  - Done: finished in the month (done_at) and not cancelled now;
 *  - Cancelled: cancelled in the month;
 *  - Reissued: taken in the month to replace another letter (also counted in Documents);
 *  - In progress: taken by the end of the month (by now for the current one) and not done or cancelled by then.
 *
 * Done letters may have been taken in an earlier month, so Documents minus Done need not equal In progress.
 * Imported letters with no date are left out: they got the import time as created_at, so their month is unknown.
 * The CampusScope on Letter limits a campus user to their own campuses.
 */
class MonthlyLetters
{
    private const COUNTS = ['taken', 'done', 'in_progress', 'cancelled', 'reissued'];

    /**
     * @param  array{campus_id?: int|string|null, month?: string|null}  $filters
     * @param  list<int>|null  $campusIds  the user's campuses (null = every campus), for the campus list and table
     */
    public function __construct(private array $filters, private ?array $campusIds = null) {}

    public function toArray(): array
    {
        $timezone = config('students.letters.timezone');
        $currentMonth = now($timezone)->format('Y-m');
        $month = CarbonImmutable::createFromFormat('!Y-m', $this->filters['month'] ?? $currentMonth, $timezone);
        $campusId = empty($this->filters['campus_id']) ? null : (int) $this->filters['campus_id'];

        $undatedIds = $this->undatedIds($campusId);
        $letters = $this->letters($campusId)->whereNotIn('id', $undatedIds)->values();

        [$from, $to] = $this->bounds($month);
        $byType = $this->typeRows($letters, $from, $to);
        $campuses = Campus::query()->ordered()
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))->get();

        $byMonth = [];
        for ($m = $month->startOfYear(); $m <= $month; $m = $m->addMonth()) {
            $counts = $this->count($letters, ...$this->bounds($m));
            $byMonth[] = ['month' => $m->format('Y-m'), 'label' => $m->format('F'), 'taken' => $counts['taken'], 'done' => $counts['done'], 'cancelled' => $counts['cancelled']];
        }

        $campus = $campusId === null ? null : $campuses->firstWhere('id', $campusId);

        return [
            'month' => $month->format('Y-m'),
            'month_name' => $month->format('F Y'),
            'current_month' => $currentMonth,
            'campus' => $campus ? ['id' => $campus->id, 'label' => $campus->name_en] : null,
            'campuses' => $campuses->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all(),
            'totals' => $this->count($letters, $from, $to),
            'by_type' => $byType,
            'by_campus' => $this->campusRows($campuses, $campusId, $letters->groupBy(fn ($l) => (int) $l->campus_id), $from, $to),
            'by_month' => $byMonth,
            'undated' => count($undatedIds),
        ];
    }

    /** Only the columns the counting needs, as plain rows. Dates stay the stored UTC "Y-m-d H:i:s" text. */
    private function letters(?int $campusId): Collection
    {
        return Letter::query()
            ->when($campusId !== null, fn ($q) => $q->where('campus_id', $campusId))
            ->toBase()
            ->get(['id', 'letter_type', 'copy_of_type', 'campus_id', 'status', 'created_at', 'done_at', 'cancelled_at', 'replaces_letter_id']);
    }

    /** Imported letters with no date: no issue date and, being bulk-inserted, no "created" line in the change log. */
    private function undatedIds(?int $campusId): array
    {
        return Letter::query()
            ->when($campusId !== null, fn ($q) => $q->where('campus_id', $campusId))
            ->whereNull('issue_date')
            ->whereNotIn('id', ActivityLog::query()->where('record_type', 'Letter')->where('event', 'created')->select('record_id'))
            ->pluck('id')->all();
    }

    /** @return array{0: string, 1: string} first instant of the month and of the next one, as stored (UTC) */
    private function bounds(CarbonImmutable $month): array
    {
        return [$month->utc()->format('Y-m-d H:i:s'), $month->addMonth()->utc()->format('Y-m-d H:i:s')];
    }

    /** @return array{taken: int, done: int, in_progress: int, cancelled: int, reissued: int} */
    private function count(Collection $letters, string $from, string $to): array
    {
        $within = fn (?string $at) => $at !== null && $at >= $from && $at < $to;
        // "In progress" is how things stood at the end of the month; for the running month, how they stand now.
        $end = min($to, now()->addSecond()->utc()->format('Y-m-d H:i:s'));
        $before = fn (?string $at) => $at !== null && $at < $end;

        $counts = array_fill_keys(self::COUNTS, 0);
        foreach ($letters as $l) {
            if ($within($l->created_at)) {
                $counts['taken']++;
                $counts['reissued'] += $l->replaces_letter_id !== null ? 1 : 0;
            }
            $counts['done'] += $within($l->done_at) && $l->status !== 'cancelled' ? 1 : 0;
            $counts['cancelled'] += $within($l->cancelled_at) ? 1 : 0;

            // A finished letter whose finish date is unknown is not waiting for anyone.
            $finishedUndated = $l->done_at === null && in_array($l->status, ['done', 'reissue_pending', 'replaced'], true);
            if ($before($l->created_at) && ! $before($l->done_at) && ! $before($l->cancelled_at) && ! $finishedUndated) {
                $counts['in_progress']++;
            }
        }

        return $counts;
    }

    /**
     * Every active letter type (even at 0), inactive types with letters, and "No type" when needed. A copy is its own
     * document: it is counted only in a "Copy of ..." row under its original, shown when it has figures.
     */
    private function typeRows(Collection $letters, string $from, string $to): array
    {
        $copyType = config('students.letters.copy_type');
        [$copies, $originals] = $letters->partition(fn ($l) => $l->letter_type === $copyType);
        $byCode = $originals->groupBy(fn ($l) => (string) $l->letter_type);
        // "" = which document was copied is not recorded.
        $copiesByCode = $copies->groupBy(fn ($l) => $l->copy_of_type === $copyType ? '' : (string) $l->copy_of_type);

        $rows = [];
        $add = function (string $key, string $label, Collection $mine, bool $evenAtZero = false) use (&$rows, $from, $to) {
            $row = $this->row($key, $label, $mine, $from, $to);
            if ($evenAtZero || $this->hasFigures($row)) {
                $rows[] = $row;
            }
        };

        $types = LookupOption::where('type', 'letter_type')->where('code', '!=', $copyType)->orderBy('sort_order')->orderBy('name_en')->get();
        foreach ($types as $type) {
            $add($type->code, $type->name_en, $byCode->pull($type->code, collect()), $type->is_active);
            $add("{$copyType}:{$type->code}", "Copy of {$type->name_en}", $copiesByCode->pull($type->code, collect()));
        }
        // What is left: letters with no type, or with a code that is no longer in Academic Setup.
        foreach ($byCode->keys()->merge($copiesByCode->keys())->unique() as $code) {
            $code = (string) $code;
            $add($code, $code === '' ? 'No type' : $code, $byCode->get($code, collect()));
            $add("{$copyType}:{$code}", $code === '' ? 'Copy (document not recorded)' : "Copy of {$code}", $copiesByCode->get($code, collect()));
        }

        return $this->withTotal($rows);
    }

    private function campusRows(Collection $campuses, ?int $campusId, Collection $byCampus, string $from, string $to): array
    {
        $rows = [];
        foreach ($campuses as $campus) {
            $row = $this->row((string) $campus->id, $campus->name_en, $byCampus->get($campus->id, collect()), $from, $to);
            $chosen = $campusId === null ? $campus->is_active : $campus->id === $campusId;
            if ($chosen || $this->hasFigures($row)) {
                $rows[] = $row;
            }
        }
        $none = $this->row('', 'No campus', $byCampus->get(0, collect()), $from, $to);
        if ($this->hasFigures($none)) {
            $rows[] = $none;
        }

        return $this->withTotal($rows);
    }

    private function row(string $key, string $label, Collection $letters, string $from, string $to): array
    {
        return ['key' => $key, 'label' => $label, ...$this->count($letters, $from, $to)];
    }

    private function hasFigures(array $row): bool
    {
        return array_sum(array_intersect_key($row, array_flip(self::COUNTS))) > 0;
    }

    /** @return array{rows: list<array>, total: array<string, int>} */
    private function withTotal(array $rows): array
    {
        $total = [];
        foreach (self::COUNTS as $key) {
            $total[$key] = array_sum(array_column($rows, $key));
        }

        return ['rows' => $rows, 'total' => $total];
    }
}
