<?php

namespace App\Services\Reports;

use App\Models\AppSetting;
use App\Models\Attendance\AttendanceClass;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Models\YearOneRecord;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * The registrar's "students who paid to enter Year 1" board for one batch, campus by campus.
 *
 * Paid = the Y1S1 semester status is active and not Unpaid (the monthly report's rule). Only Bachelor and
 * Associate, as on the other reports. Today = of those, the ones whose Date Register is today.
 * Earlier batches are counted the same way, unless the office typed the figure (old data may be incomplete).
 * The plan (target) and the enrolment dates are typed by the office and kept per batch; config holds the
 * registrar's starting figures (students.year_one).
 * When the office closes a batch's enrolment season, its board is frozen as it stands: that is the figure
 * later years are compared with. Students can still be registered, and every other report goes on counting.
 */
class YearOneBoard
{
    private ?Collection $shifts = null;

    private ?Collection $majors = null;

    /**
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private ?int $batchId = null, private ?array $campusIds = null) {}

    /** Campus names as the office renamed them on the board, for every batch. */
    public const NAMES_KEY = 'year_one_board_names';

    private static function closedKey(int $batchId): string
    {
        return "year_one_closed:{$batchId}";
    }

    /** @return ?array{date: string, at: string, by: ?string, data: array, registered: list<array>} the closed season */
    public static function closed(int $batchId): ?array
    {
        return json_decode((string) AppSetting::get(self::closedKey($batchId)), true) ?: null;
    }

    /** Freezes the chosen batch's board as it is now. Every campus is kept, whoever closes it. */
    public function close(User $by): void
    {
        $all = new self($this->batchId);
        [$batches, $batch] = $all->batches();
        if (! $batch || self::closed($batch->id)) {
            return;
        }
        $today = AttendanceClass::localToday()->format('Y-m-d');
        $paid = $all->paid([$batch->id, ...$all->previous($batches, $batch)->pluck('id')->all()]);
        $data = $all->build($batches, $batch, $paid, $today);

        AppSetting::put(self::closedKey($batch->id), json_encode([
            'date' => $today,
            'at' => now()->toIso8601String(),
            'by' => $by->name,
            'data' => $data,
            // Who registered on the last day, so that day's list does not grow afterwards.
            'registered' => $all->registered($paid->where('batch_id', $batch->id), $today, array_column($data['campuses'], 'id')),
        ]), $by->id);
    }

    public static function reopen(int $batchId, User $by): void
    {
        AppSetting::put(self::closedKey($batchId), null, $by->id);
    }

    /** @return array<int, string> campus id => name */
    public static function names(): array
    {
        return json_decode((string) AppSetting::get(self::NAMES_KEY), true) ?: [];
    }

    public static function settingKey(int $batchId): string
    {
        return "year_one_board:{$batchId}";
    }

    /** @return array{intakes?: array<string, array<int, int>>, targets?: array<int, int>, previous?: array<int, array<int, int>>, dates?: list<array<string, ?string>>} */
    public static function settings(int $batchId): array
    {
        return json_decode((string) AppSetting::get(self::settingKey($batchId)), true) ?: [];
    }

    /**
     * The board of a day, and that month day by day.
     *
     * Today is counted live. A past day shows what was saved that day; a day nothing was saved is worked
     * out from Date Register (the students who had registered by then, with their status of now).
     *
     * @param  string|null  $date  "2027-01-02"; null or a future day = today
     */
    public function toArray(?string $date = null): array
    {
        $today = AttendanceClass::localToday();
        $date = $date === null || $date > $today->format('Y-m-d') ? $today->format('Y-m-d') : $date;
        [$batches, $batch] = $this->batches();
        $options = $batches->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?: $b->name_en])->all();
        if (! $batch) {
            return ['batch_id' => null, 'batch_label' => null, 'batches' => $options, 'date' => $date, 'today' => $today->format('Y-m-d'), 'saved_at' => null, 'source' => 'live', 'closed' => null, 'campuses' => [], 'days' => []];
        }
        $closed = self::closed($batch->id);
        // A closed season ends on the day it was closed.
        $date = $closed ? min($date, $closed['date']) : $date;
        $final = $closed && $date === $closed['date'];

        $paid = $this->paid([$batch->id, ...$this->previous($batches, $batch)->pluck('id')->all()]);
        $month = substr($date, 0, 7);
        $records = YearOneRecord::query()->where('batch_id', $batch->id)
            ->whereDate('date', '>=', "{$month}-01")->whereDate('date', '<=', "{$month}-31")
            ->get()->keyBy(fn (YearOneRecord $r) => $r->date->format('Y-m-d'));

        $saved = ! $final && $date < $today->format('Y-m-d') ? $records->get($date) : null;
        $data = match (true) {
            $final => $this->onlyMine($closed['data']),
            $saved !== null => $this->onlyMine($saved->data),
            default => $this->build($batches, $batch, $paid, $date),
        };
        $savedAt = $final ? CarbonImmutable::parse($closed['at']) : $saved?->updated_at;
        $savedAt = $savedAt?->setTimezone($today->timezone)->format('g:i A');

        return [
            'batch_id' => $batch->id,
            'batch_label' => $batch->code ?: $batch->name_en,
            'batches' => $options,
            'date' => $date,
            'today' => $today->format('Y-m-d'),
            'saved_at' => $savedAt,
            // The time on the sheet: now for today, the time it was saved for a past day.
            'time' => $savedAt
                ?? ($date === $today->format('Y-m-d') ? CarbonImmutable::now($today->timezone)->format('g:i A') : null),
            'batch_number' => (int) preg_replace('/\D/', '', (string) ($batch->code ?: $batch->name_en)),
            'source' => $final ? 'closed' : ($saved ? 'saved' : ($date === $today->format('Y-m-d') ? 'live' : 'calculated')),
            'closed' => $closed ? ['date' => $closed['date'], 'by' => $closed['by']] : null,
            ...$this->withTotals($data),
            'days' => $this->days($batch, $data['campuses'], $paid, $records, $month, $closed),
        ];
    }

    /**
     * Keeps today's board of the newest batch. Run each evening, and when the board is opened, so a day is
     * not lost if the evening run did not happen. Only with every campus in sight, never a part of them.
     */
    public function record(): void
    {
        if ($this->campusIds !== null) {
            return;
        }
        [$batches, $batch] = (new self)->batches();
        if (! $batch || self::closed($batch->id)) {
            return;
        }
        $date = AttendanceClass::localToday()->format('Y-m-d');
        $data = $this->build($batches, $batch, $this->paid([$batch->id, ...$this->previous($batches, $batch)->pluck('id')->all()]), $date);
        if ($data['campuses'] === []) {
            return;
        }
        $record = YearOneRecord::query()->where('batch_id', $batch->id)->whereDate('date', $date)->first()
            ?? new YearOneRecord(['batch_id' => $batch->id, 'date' => $date]);
        $record->data = $data;
        $record->updated_at = now();
        $record->save();
    }

    /** @return array{0: Collection<int, Batch>, 1: ?Batch} every batch, newest first, and the chosen one */
    private function batches(): array
    {
        // "B9" comes before "B10": by the number in the code.
        $batches = Batch::query()->get()->sortByDesc(fn (Batch $b) => (int) preg_replace('/\D/', '', (string) ($b->code ?: $b->name_en)))->values();

        return [$batches, $batches->firstWhere('id', $this->batchId) ?? $batches->first()];
    }

    private function previous(Collection $batches, Batch $batch): Collection
    {
        return $batches->slice($batches->search(fn (Batch $b) => $b->is($batch)) + 1, (int) config('students.daily_statistics.previous_batches'))->values();
    }

    /** The figures per campus of one day, without totals: this is what is saved. */
    private function build(Collection $batches, Batch $batch, Collection $paid, string $date): array
    {
        $settings = self::settings($batch->id);
        // Who had registered by that day. A record with no Date Register is an old one: always counted.
        $current = $paid->where('batch_id', $batch->id)->filter(fn ($s) => $s['date'] === null || $s['date'] <= $date);

        $keys = $this->sheetCampuses();
        $names = self::names();
        $targets = $this->plan($batch);
        $campuses = Campus::query()
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->orderBy('sort_order')->orderBy('id')->get()
            // A campus with no student in any of these batches, no plan and no figure would be an empty column.
            ->filter(fn (Campus $c) => $paid->contains('campus_id', $c->id) || isset($targets[$c->id]) || isset($keys[$c->id]))
            ->values();
        $ids = $campuses->pluck('id')->all();
        $values = fn (callable $value) => collect($ids)->mapWithKeys(fn ($id) => [$id => $value($id)])->all();
        $count = fn (Collection $list) => $values(fn ($campus) => $list->where('campus_id', $campus)->count());

        $intakes = Intake::query()->whereIn('id', $current->pluck('intake_id')->filter()->unique())->orderBy('sort_order')->orderBy('name_en')->get()
            ->map(fn (Intake $i) => ['label' => $i->name_en, 'values' => $count($current->where('intake_id', $i->id))])->values()->all();
        if ($current->whereNull('intake_id')->isNotEmpty()) {
            $intakes[] = ['label' => 'No intake', 'values' => $count($current->whereNull('intake_id'))];
        }

        // The office can type an intake's figure; it wins over the count, as for earlier batches.
        $counted = collect($intakes)->keyBy('label');
        $typed = $settings['intakes'] ?? [];
        $intakes = $counted->keys()->merge(array_keys($typed))->unique()->map(fn ($label) => [
            'label' => $label,
            'typed' => array_map('intval', array_keys($typed[$label] ?? [])),
            'values' => $values(fn ($campus) => $typed[$label][$campus] ?? $counted->get($label)['values'][$campus] ?? 0),
        ])->sortBy(fn (array $i) => [$i['label'] === 'No intake', $i['label']])->values()->all();

        $extra = $this->typedExtra($batch, $current);
        $totals = $values(fn ($campus) => $current->where('campus_id', $campus)->count() + ($extra[$campus] ?? 0));

        return [
            // One name each, as the student list writes it, unless the office renamed it on the board.
            'campuses' => $campuses->map(fn (Campus $c) => ['id' => $c->id, 'label' => $names[$c->id] ?? $c->name_en])->all(),
            'paid_today' => ['values' => $count($current->where('date', $date))],
            'female_today' => ['values' => $count($current->where('date', $date)->where('gender', 'F'))],
            'female_total' => ['values' => $count($current->where('gender', 'F'))],
            'target' => ['values' => $values(fn ($id) => $targets[$id] ?? null)],
            'intakes' => $intakes,
            'total' => ['label' => $batch->code ?: $batch->name_en, 'year' => $this->year($batch), 'values' => $totals],
            'previous' => $this->previous($batches, $batch)->map(function (Batch $b) use ($values, $paid, $settings, $keys) {
                $typed = $settings['previous'][$b->id] ?? [];
                $list = $paid->where('batch_id', $b->id);
                $given = (array) config('students.year_one.history.'.($b->code ?: $b->name_en));
                $final = self::closed($b->id)['data']['total']['values'] ?? [];

                return [
                    'batch_id' => $b->id, 'label' => $b->code ?: $b->name_en, 'year' => $this->year($b),
                    'typed' => array_map('intval', array_keys($typed)),
                    // Typed, else the figure its season closed with, else the registrar's, else counted. A batch never
                    // loaded is a dash, not a zero.
                    'values' => $values(fn ($campus) => $typed[$campus] ?? $final[$campus] ?? $given[$keys[$campus] ?? ''] ?? ($list->isEmpty() ? null : $list->where('campus_id', $campus)->count())),
                ];
            })->all(),
            'dates' => $settings['dates'] ?? $campuses
                ->map(function (Campus $c) use ($batch, $keys, $names) {
                    [$first, $second] = config('students.year_one.dates.'.($batch->code ?: $batch->name_en).'.'.($keys[$c->id] ?? ''), [null, null]);

                    return ['label' => $names[$c->id] ?? $c->name_en, 'first' => $first, 'second' => $second];
                })
                ->filter(fn (array $line) => $line['first'] !== null)->values()->all(),
        ];
    }

    /** @return array<int, int> campus id => how far the typed intake figures are above (or below) the student list */
    private function typedExtra(Batch $batch, Collection $current): array
    {
        $ids = Intake::query()->pluck('id', 'name_en');
        $extra = [];
        foreach (self::settings($batch->id)['intakes'] ?? [] as $label => $campuses) {
            foreach ($campuses as $campus => $typed) {
                $counted = $current->where('campus_id', (int) $campus)->where('intake_id', $ids->get($label, 0))->count();
                $extra[(int) $campus] = ($extra[(int) $campus] ?? 0) + $typed - $counted;
            }
        }

        return $extra;
    }

    /**
     * One campus for each column of config: of those matching, the one the students are in, so an old empty
     * campus with another spelling does not take the column.
     *
     * @return array<int, string> campus id => column
     */
    private function sheetCampuses(): array
    {
        $all = Campus::query()->orderBy('id')->get(['id', 'code', 'name_en']);
        $students = Student::query()->selectRaw('campus_id, count(*) as n')->groupBy('campus_id')->toBase()->pluck('n', 'campus_id');
        $found = [];
        foreach ((array) config('students.year_one.campuses') as $key => $column) {
            $words = array_map('mb_strtolower', $column['match']);
            $campus = $all->filter(fn (Campus $c) => in_array(mb_strtolower((string) $c->code), $words, true) || in_array(mb_strtolower($c->name_en), $words, true))
                ->sortByDesc(fn (Campus $c) => (int) ($students[$c->id] ?? 0))->first();
            if ($campus) {
                $found[$campus->id] = $key;
            }
        }

        return $found;
    }

    /** @return array<int, int> campus id => plan */
    private function plan(Batch $batch): array
    {
        $given = (array) config('students.year_one.plan.'.($batch->code ?: $batch->name_en));
        $plan = [];
        foreach ($this->sheetCampuses() as $id => $key) {
            if (isset($given[$key]) && ($this->campusIds === null || in_array($id, $this->campusIds, true))) {
                $plan[$id] = $given[$key];
            }
        }

        return array_replace($plan, self::settings($batch->id)['targets'] ?? []);
    }

    private function year(Batch $batch): ?int
    {
        $number = (int) preg_replace('/\D/', '', (string) ($batch->code ?: $batch->name_en));

        return $batch->start_year ?? ($number ? (int) config('students.year_one.year_of_batch_1') + $number - 1 : null);
    }

    /** A saved day holds every campus: a campus user gets their own columns only. */
    private function onlyMine(array $data): array
    {
        if ($this->campusIds === null) {
            return $data;
        }
        $mine = fn (array $row) => [...$row, 'values' => array_intersect_key($row['values'], array_flip($this->campusIds))];
        $data['campuses'] = array_values(array_filter($data['campuses'], fn ($c) => in_array($c['id'], $this->campusIds, true)));
        // Days saved before female students were counted have no such rows.
        foreach (array_intersect(['paid_today', 'female_today', 'female_total', 'target', 'total'], array_keys($data)) as $key) {
            $data[$key] = $mine($data[$key]);
        }
        $data['intakes'] = array_map($mine, $data['intakes']);
        $data['previous'] = array_map($mine, $data['previous']);

        return $data;
    }

    /** Adds each row's total and the percentage of the plan. */
    private function withTotals(array $data): array
    {
        $sum = function (array $row): array {
            $known = array_filter($row['values'], fn ($v) => $v !== null);

            return [...$row, 'total' => $known === [] ? null : array_sum($known)];
        };
        foreach (array_intersect(['paid_today', 'female_today', 'female_total', 'target', 'total'], array_keys($data)) as $key) {
            $data[$key] = $sum($data[$key]);
        }
        $data['intakes'] = array_map($sum, $data['intakes']);
        $data['previous'] = array_map($sum, $data['previous']);

        $target = $data['target'];
        $values = [];
        foreach ($data['total']['values'] as $id => $have) {
            $values[$id] = $this->percent($have, $target['values'][$id] ?? null);
        }
        // Against the campuses that have a plan only, so a campus without one does not inflate it.
        $planned = array_intersect_key($data['total']['values'], array_filter($target['values'], fn ($v) => $v !== null));
        $data['percent'] = ['values' => $values, 'total' => $this->percent(array_sum($planned), $target['total'])];

        return $data;
    }

    private function percent(int|float $have, int|float|null $plan): ?float
    {
        return $plan ? round($have / $plan * 100, 2) : null;
    }

    /**
     * The month day by day, newest first: the total of each campus at the end of the day and how much it
     * rose since the day before. A day with a saved record shows it; today and unsaved days are counted.
     */
    private function days(Batch $batch, array $campuses, Collection $paid, Collection $records, string $month, ?array $closed): array
    {
        $today = AttendanceClass::localToday()->format('Y-m-d');
        $last = $closed['date'] ?? $today;
        $ids = array_column($campuses, 'id');
        $students = $paid->where('batch_id', $batch->id);
        $targets = array_intersect_key($this->plan($batch), array_flip($ids));
        $calculated = function (string $date) use ($batch, $students, $ids): array {
            $current = $students->filter(fn ($s) => $s['date'] === null || $s['date'] <= $date);
            $counts = $current->countBy('campus_id');
            $extra = $this->typedExtra($batch, $current);

            return array_combine($ids, array_map(fn ($id) => $counts->get($id, 0) + ($extra[$id] ?? 0), $ids));
        };

        $first = CarbonImmutable::parse("{$month}-01");
        // The first row's rise needs the day before it.
        $eve = $first->subDay()->format('Y-m-d');
        $before = YearOneRecord::query()->where('batch_id', $batch->id)->whereDate('date', $eve)->first();
        $previous = $before ? array_intersect_key($before->data['total']['values'], array_flip($ids)) : $calculated($eve);

        $days = [];
        for ($day = $first; $day->format('Y-m') === $month && $day->format('Y-m-d') <= $last; $day = $day->addDay()) {
            $date = $day->format('Y-m-d');
            $final = $closed && $date === $closed['date'];
            $record = ! $final && $date < $today ? $records->get($date) : null;
            $kept = $final ? $closed['data'] : $record?->data;
            $values = $kept ? array_intersect_key($kept['total']['values'], array_flip($ids)) : $calculated($date);
            $change = [];
            foreach ($values as $id => $value) {
                $change[$id] = $value - ($previous[$id] ?? 0);
            }
            $days[] = [
                'date' => $date,
                'source' => $final ? 'closed' : ($record ? 'saved' : ($date === $today ? 'live' : 'calculated')),
                'values' => $values,
                'change' => $change,
                'total' => array_sum($values),
                'total_change' => array_sum($change),
                'registered' => $final
                    ? array_values(array_filter($closed['registered'], fn (array $row) => in_array($row['campus_id'], $ids, true)))
                    : $this->registered($students, $date, $ids),
                'percent' => $this->percent(array_sum(array_intersect_key($values, $targets)), $targets === [] ? null : array_sum($targets)),
            ];
            $previous = $values;
        }

        return array_reverse($days);
    }

    /** @return list<array> who registered that day: how many of each campus, shift and major */
    private function registered(Collection $students, string $date, array $ids): array
    {
        $this->shifts ??= Shift::query()->pluck('name_en', 'id');
        $this->majors ??= Major::query()->pluck('name_en', 'id');

        return $students->where('date', $date)->whereIn('campus_id', $ids)
            ->groupBy(fn ($s) => "{$s['campus_id']}|{$s['shift_id']}|{$s['major_id']}")
            ->map(fn (Collection $same) => [
                'campus_id' => $same->first()['campus_id'],
                'shift' => $this->shifts[$same->first()['shift_id']] ?? 'No shift',
                'major' => $this->majors[$same->first()['major_id']] ?? 'No major',
                'total' => $same->count(),
                'female' => $same->where('gender', 'F')->count(),
            ])
            ->sortBy([fn (array $a, array $b) => [array_search($a['campus_id'], $ids), $a['shift'], $a['major']] <=> [array_search($b['campus_id'], $ids), $b['shift'], $b['major']]])
            ->values()->all();
    }

    /** Students of these batches who paid Y1S1: their campus, intake and the day they registered. */
    private function paid(array $batchIds): Collection
    {
        $statuses = array_values(array_diff(config('students.monthly_report.active'), config('students.monthly_report.unpaid')));
        $degrees = MonthlyReport::degreeIds();
        $firstSemester = fn ($q) => $q->where('year_level', 1)->where('semester', 1);

        return Student::query()
            ->whereIn('batch_id', $batchIds)
            ->when($degrees !== [], fn ($q) => $q->whereIn('degree_type_id', $degrees))
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('campus_id', $this->campusIds))
            ->whereHas('termRecords', fn ($q) => $firstSemester($q)->whereIn('status', $statuses))
            ->with(['termRecords' => $firstSemester])
            ->get(['id', 'batch_id', 'campus_id', 'intake_id', 'shift_id', 'major_id', 'gender', 'registered_at'])
            ->map(fn (Student $s) => [
                'batch_id' => $s->batch_id, 'campus_id' => $s->campus_id, 'intake_id' => $s->intake_id, 'shift_id' => $s->shift_id, 'major_id' => $s->major_id, 'gender' => $s->gender,
                'date' => ($s->termRecords->first()?->registered_at ?? $s->registered_at)?->format('Y-m-d'),
            ])->toBase();
    }
}
