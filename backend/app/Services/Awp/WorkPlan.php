<?php

namespace App\Services\Awp;

use App\Models\Awp\AwpActivity;
use App\Models\Awp\AwpFocal;
use App\Models\User;
use Illuminate\Support\Collection;

/** The combined plan and its figures, counted the way the registrar's sheet counts them. */
class WorkPlan
{
    /** Rows in WBS order (1.2 before 1.10), each heading carrying the dates and progress of what is under it. */
    public function rows(int $year, ?int $unit, string $today): array
    {
        $all = $this->sorted($year, $unit);
        // Totals per heading, gathered from the counted rows upwards.
        $under = [];
        foreach ($all->filter->isCounted() as $a) {
            $parts = explode('.', $a->wbs);
            while (array_pop($parts) !== null && $parts !== []) {
                $under[implode('.', $parts)][] = $a;
            }
        }

        return $all->map(function (AwpActivity $a) use ($under, $today) {
            $counted = $a->isCounted();
            $children = collect($under[$a->wbs] ?? []);

            return [
                'id' => $a->id, 'unit' => $a->unit, 'wbs' => $a->wbs, 'name' => $a->name, 'heading' => ! $counted,
                'expense' => $a->expense, 'person' => $a->person, 'person_user_id' => $a->person_user_id,
                'needs_action' => $counted && $this->needsAction($a, $today), 'priority' => $a->priority,
                'status' => $counted ? $a->status : null,
                'start_date' => $counted ? $a->start_date : $children->pluck('start_date')->filter()->min(),
                'duration_days' => $counted ? $a->duration_days : null,
                'due_date' => $counted ? $a->due_date : $children->pluck('due_date')->filter()->max(),
                'finalized_on' => $a->finalized_on, 'concern_note' => $a->concern_note,
                'percent' => $this->percent($counted ? collect([$a]) : $children),
                'overdue' => $counted && $this->isOverdue($a, $today),
            ];
        })->values()->all();
    }

    /**
     * Activities of other units whose person in charge belongs to this one (member or focal). Someone who is
     * also in the activity's own unit already sees it there, so it is not repeated.
     */
    public function assignedFromOtherUnits(int $year, int $unit, string $today): array
    {
        $members = User::query()->where('is_active', true)
            ->where(fn ($q) => $q->where('awp_unit', $unit)->orWhereIn('id', AwpFocal::query()->where('unit', $unit)->whereNotNull('user_id')->select('user_id')))
            ->get()->mapWithKeys(fn (User $u) => [$u->id => $u->awpUnits()]);

        return array_values(array_filter($this->rows($year, null, $today), fn (array $r) => ! $r['heading'] && $r['unit'] !== $unit
            && $members->has($r['person_user_id']) && ! in_array($r['unit'], $members[$r['person_user_id']], true)));
    }

    /** Totals by unit and for the office, and by unit, status and due month. */
    public function summary(int $year, string $today): array
    {
        $counted = $this->sorted($year, null)->filter->isCounted();
        $soon = now()->parse($today)->addDays(30)->toDateString();
        $statuses = array_keys(config('awp.statuses'));

        $figures = function (Collection $list) use ($today, $soon, $year, $statuses) {
            $months = [];
            foreach ($statuses as $status) {
                // Jan..Dec of the plan year, then "no due date / other year".
                $row = array_fill(0, 13, 0);
                foreach ($list->where('status', $status) as $a) {
                    $row[$a->due_date && str_starts_with($a->due_date, "{$year}-") ? (int) substr($a->due_date, 5, 2) - 1 : 12]++;
                }
                $months[$status] = $row;
            }

            return [
                'total' => $list->count(),
                ...collect($statuses)->mapWithKeys(fn ($s) => [$s => $list->where('status', $s)->count()])->all(),
                'percent' => $this->percent($list),
                'overdue' => $list->filter(fn ($a) => $this->isOverdue($a, $today))->count(),
                'due_soon' => $list->filter(fn ($a) => $a->status !== 'done' && $a->due_date >= $today && $a->due_date <= $soon)->count(),
                'months' => $months,
            ];
        };

        return [
            'units' => collect(config('awp.units'))->map(fn ($name, $unit) => ['unit' => $unit, 'name' => $name, ...$figures($counted->where('unit', $unit))])->values()->all(),
            'all' => $figures($counted),
        ];
    }

    /**
     * For the pop-up after sign-in: per unit, the open activities that are overdue or due within `$days`,
     * earliest first.
     */
    public function alerts(string $today, ?array $units, int $days): array
    {
        $until = now()->parse($today)->addDays($days)->toDateString();
        $open = AwpActivity::query()->whereNotIn('status', ['done', 'on_hold'])->whereNotNull('due_date')->where('due_date', '<=', $until)
            ->when($units, fn ($q) => $q->whereIn('unit', $units))->orderBy('due_date')->orderBy('id')->get()->filter->isCounted();

        $position = array_flip(array_keys(config('awp.units')));
        $focals = AwpFocal::query()->pluck('name', 'unit');

        return $open->groupBy('unit')->sortBy(fn ($list, int $unit) => $position[$unit] ?? 99)->map(fn (Collection $list, int $unit) => [
            'unit' => $unit,
            'name' => config("awp.units.{$unit}"),
            'overdue' => $list->where('due_date', '<', $today)->count(),
            'due_soon' => $list->where('due_date', '>=', $today)->count(),
            // What is still ahead first, then the most recently missed.
            'items' => $list->where('due_date', '>=', $today)->concat($list->where('due_date', '<', $today)->reverse())
                ->take((int) config('awp.remind_list_limit'))
                ->map(fn ($a) => ['wbs' => $a->wbs, 'name' => $a->name, 'person' => $a->person, 'focal' => $focals[$a->unit] ?? null, 'due_date' => $a->due_date, 'overdue' => $a->due_date < $today])->values()->all(),
        ])->values()->all();
    }

    /**
     * The notes of the sign-in pop-up: one per open activity that starts or is due within `$days`, or is
     * overdue by no more than that. Closest date first, then by priority. Older overdue ones are only
     * counted, so that they are not forgotten.
     */
    public function notes(string $today, ?array $units, int $days): array
    {
        $from = now()->parse($today)->subDays($days)->toDateString();
        $until = now()->parse($today)->addDays($days)->toDateString();
        $open = AwpActivity::query()->whereNotIn('status', ['done', 'on_hold'])
            ->when($units, fn ($q) => $q->whereIn('unit', $units))->get()->filter->isCounted();
        $focals = AwpFocal::query()->pluck('name', 'unit');
        $rank = array_flip(config('awp.priorities'));

        $items = $open->map(function (AwpActivity $a) use ($today, $from, $until, $focals) {
            [$date, $type] = match (true) {
                $a->start_date !== null && $a->start_date >= $today && $a->start_date <= $until => [$a->start_date, 'start'],
                $a->due_date !== null && $a->due_date >= $today && $a->due_date <= $until => [$a->due_date, 'due'],
                $a->due_date !== null && $a->due_date < $today && $a->due_date >= $from => [$a->due_date, 'overdue'],
                default => [null, null],
            };

            return $date === null ? null : [
                'id' => $a->id, 'unit' => $a->unit, 'name' => $a->name, 'priority' => $a->priority, 'date' => $date, 'type' => $type,
                'person' => $a->person, 'focal' => $focals[$a->unit] ?? null,
            ];
        })->filter()->sortBy([
            fn ($a, $b) => abs(now()->parse($today)->diffInDays($a['date'])) <=> abs(now()->parse($today)->diffInDays($b['date'])),
            fn ($a, $b) => ($rank[$a['priority']] ?? 9) <=> ($rank[$b['priority']] ?? 9),
            fn ($a, $b) => [$a['unit'], $a['id']] <=> [$b['unit'], $b['id']],
        ])->values()->all();

        return ['items' => $items, 'older_overdue' => $open->filter(fn ($a) => $a->due_date !== null && $a->due_date < $from)->count()];
    }

    /**
     * For the calendar in the sign-in pop-up: every day from the start of this month to `$days` ahead (or the
     * month's end, if later) on which an open activity starts or is due, with the unit's focal person.
     */
    public function calendar(string $today, ?array $units, int $days): array
    {
        $now = now()->parse($today);
        $from = $now->copy()->startOfMonth()->toDateString();
        $until = max($now->copy()->endOfMonth()->toDateString(), $now->copy()->addDays($days)->toDateString());
        $open = AwpActivity::query()->whereNotIn('status', ['done', 'on_hold'])
            ->where(fn ($q) => $q->whereBetween('start_date', [$from, $until])->orWhereBetween('due_date', [$from, $until]))
            ->when($units, fn ($q) => $q->whereIn('unit', $units))->orderBy('id')->get()->filter->isCounted();
        $focals = AwpFocal::query()->pluck('name', 'unit');

        return $open->flatMap(fn (AwpActivity $a) => collect(['start' => $a->start_date, 'due' => $a->due_date])
            ->filter(fn ($date) => $date !== null && $date >= $from && $date <= $until)
            ->map(fn ($date, $type) => [
                'id' => $a->id, 'date' => $date, 'type' => $type, 'unit' => $a->unit, 'wbs' => $a->wbs, 'name' => $a->name,
                'person' => $a->person, 'focal' => $focals[$a->unit] ?? null,
            ])->values())->sortBy([['date', 'asc'], ['unit', 'asc'], ['wbs', 'asc']])->values()->all();
    }

    /**
     * What the person in charge has to act on: overdue, due within a few days, a start date that has arrived
     * with nothing started, or a High priority activity not started.
     */
    public function needsAction(AwpActivity $a, string $today): bool
    {
        if (in_array($a->status, ['done', 'on_hold'], true)) {
            return false;
        }
        $until = now()->parse($today)->addDays((int) config('awp.action_days_ahead'))->toDateString();

        return ($a->due_date !== null && $a->due_date <= $until)
            || ($a->status === 'not_started' && ($a->priority === 'High' || ($a->start_date !== null && $a->start_date <= $today)));
    }

    /** The signed-in person's own activities that need action: High priority first, then by due date. */
    public function mine(int $userId, string $today): array
    {
        $rank = array_flip(config('awp.priorities'));

        return AwpActivity::query()->where('person_user_id', $userId)->get()
            ->filter(fn (AwpActivity $a) => $a->isCounted() && $this->needsAction($a, $today))
            ->sortBy([fn ($a, $b) => [$rank[$a->priority] ?? 9, $a->due_date ?? '9999'] <=> [$rank[$b->priority] ?? 9, $b->due_date ?? '9999']])
            ->map(fn (AwpActivity $a) => [
                'id' => $a->id, 'unit' => $a->unit, 'wbs' => $a->wbs, 'name' => $a->name, 'priority' => $a->priority, 'status' => $a->status,
                'due_date' => $a->due_date, 'overdue' => $this->isOverdue($a, $today),
            ])->values()->all();
    }

    public function isOverdue(AwpActivity $a, string $today): bool
    {
        return $a->status !== 'done' && $a->due_date !== null && $a->due_date < $today;
    }

    private function sorted(int $year, ?int $unit): Collection
    {
        return AwpActivity::query()->where('year', $year)->when($unit, fn ($q) => $q->where('unit', $unit))->get()
            ->sort(fn ($a, $b) => version_compare($a->wbs, $b->wbs))->values();
    }

    private function percent(Collection $list): int
    {
        return $list->isEmpty() ? 0 : (int) round(100 * $list->avg(fn ($a) => config("awp.statuses.{$a->status}.weight", 0)));
    }
}
