<?php

namespace App\Services\Reports;

use App\Models\AppSetting;
use App\Models\Attendance\AttendanceClass;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Intake;
use App\Models\Student;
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
 */
class YearOneBoard
{
    /**
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private ?int $batchId = null, private ?array $campusIds = null) {}

    public static function settingKey(int $batchId): string
    {
        return "year_one_board:{$batchId}";
    }

    /** @return array{targets?: array<int, int>, previous?: array<int, array<int, int>>, dates?: list<array<string, ?string>>} */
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
            return ['batch_id' => null, 'batch_label' => null, 'batches' => $options, 'date' => $date, 'today' => $today->format('Y-m-d'), 'saved_at' => null, 'source' => 'live', 'campuses' => [], 'days' => []];
        }

        $paid = $this->paid([$batch->id, ...$this->previous($batches, $batch)->pluck('id')->all()]);
        $month = substr($date, 0, 7);
        $records = YearOneRecord::query()->where('batch_id', $batch->id)
            ->whereDate('date', '>=', "{$month}-01")->whereDate('date', '<=', "{$month}-31")
            ->get()->keyBy(fn (YearOneRecord $r) => $r->date->format('Y-m-d'));

        $saved = $date < $today->format('Y-m-d') ? $records->get($date) : null;
        $data = $saved ? $this->onlyMine($saved->data) : $this->build($batches, $batch, $paid, $date);

        return [
            'batch_id' => $batch->id,
            'batch_label' => $batch->code ?: $batch->name_en,
            'batches' => $options,
            'date' => $date,
            'today' => $today->format('Y-m-d'),
            'saved_at' => $saved?->updated_at->setTimezone($today->timezone)->format('g:i A'),
            // The time on the sheet: now for today, the time it was saved for a past day.
            'time' => $saved?->updated_at->setTimezone($today->timezone)->format('g:i A')
                ?? ($date === $today->format('Y-m-d') ? CarbonImmutable::now($today->timezone)->format('g:i A') : null),
            'batch_number' => (int) preg_replace('/\D/', '', (string) ($batch->code ?: $batch->name_en)),
            'source' => $saved ? 'saved' : ($date === $today->format('Y-m-d') ? 'live' : 'calculated'),
            ...$this->withTotals($data),
            'days' => $this->days($batch, $data['campuses'], $paid, $records, $month),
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
        if (! $batch) {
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

        return [
            'campuses' => $campuses->map(fn (Campus $c) => [
                'id' => $c->id, 'label' => $c->name_en,
                'label_kh' => config('students.year_one.campuses.'.($keys[$c->id] ?? '').'.label') ?? $c->name_kh,
            ])->all(),
            'paid_today' => ['values' => $count($current->where('date', $date))],
            'female_today' => ['values' => $count($current->where('date', $date)->where('gender', 'F'))],
            'female_total' => ['values' => $count($current->where('gender', 'F'))],
            'target' => ['values' => $values(fn ($id) => $targets[$id] ?? null)],
            'intakes' => $intakes,
            'total' => ['label' => $batch->code ?: $batch->name_en, 'year' => $this->year($batch), 'values' => $count($current)],
            'previous' => $this->previous($batches, $batch)->map(function (Batch $b) use ($values, $paid, $settings, $keys) {
                $typed = $settings['previous'][$b->id] ?? [];
                $list = $paid->where('batch_id', $b->id);
                $given = (array) config('students.year_one.history.'.($b->code ?: $b->name_en));

                return [
                    'batch_id' => $b->id, 'label' => $b->code ?: $b->name_en, 'year' => $this->year($b),
                    'typed' => array_map('intval', array_keys($typed)),
                    // Typed, else the registrar's figure, else counted. A batch never loaded is a dash, not a zero.
                    'values' => $values(fn ($campus) => $typed[$campus] ?? $given[$keys[$campus] ?? ''] ?? ($list->isEmpty() ? null : $list->where('campus_id', $campus)->count())),
                ];
            })->all(),
            'dates' => $settings['dates'] ?? config('students.year_one.dates.'.($batch->code ?: $batch->name_en), []),
        ];
    }

    /** @return array<int, string> campus id => its column in config, one campus for each column */
    private function sheetCampuses(): array
    {
        $all = Campus::query()->get(['id', 'code', 'name_en']);
        $found = [];
        foreach ((array) config('students.year_one.campuses') as $key => $column) {
            foreach ($column['match'] as $word) {
                $campus = $all->first(fn (Campus $c) => strcasecmp((string) $c->code, $word) === 0 || strcasecmp($c->name_en, $word) === 0);
                if ($campus) {
                    $found[$campus->id] = $key;
                    break;
                }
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
    private function days(Batch $batch, array $campuses, Collection $paid, Collection $records, string $month): array
    {
        $today = AttendanceClass::localToday()->format('Y-m-d');
        $ids = array_column($campuses, 'id');
        $students = $paid->where('batch_id', $batch->id);
        $targets = array_intersect_key($this->plan($batch), array_flip($ids));
        $calculated = function (string $date) use ($students, $ids): array {
            $counts = $students->filter(fn ($s) => $s['date'] === null || $s['date'] <= $date)->countBy('campus_id');

            return array_combine($ids, array_map(fn ($id) => $counts->get($id, 0), $ids));
        };

        $first = CarbonImmutable::parse("{$month}-01");
        // The first row's rise needs the day before it.
        $eve = $first->subDay()->format('Y-m-d');
        $before = YearOneRecord::query()->where('batch_id', $batch->id)->whereDate('date', $eve)->first();
        $previous = $before ? array_intersect_key($before->data['total']['values'], array_flip($ids)) : $calculated($eve);

        $days = [];
        for ($day = $first; $day->format('Y-m') === $month && $day->format('Y-m-d') <= $today; $day = $day->addDay()) {
            $date = $day->format('Y-m-d');
            $record = $date < $today ? $records->get($date) : null;
            $values = $record ? array_intersect_key($record->data['total']['values'], array_flip($ids)) : $calculated($date);
            $change = [];
            foreach ($values as $id => $value) {
                $change[$id] = $value - ($previous[$id] ?? 0);
            }
            $days[] = [
                'date' => $date,
                'source' => $record ? 'saved' : ($date === $today ? 'live' : 'calculated'),
                'values' => $values,
                'change' => $change,
                'total' => array_sum($values),
                'total_change' => array_sum($change),
                'percent' => $this->percent(array_sum(array_intersect_key($values, $targets)), $targets === [] ? null : array_sum($targets)),
            ];
            $previous = $values;
        }

        return array_reverse($days);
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
            ->get(['id', 'batch_id', 'campus_id', 'intake_id', 'gender', 'registered_at'])
            ->map(fn (Student $s) => [
                'batch_id' => $s->batch_id, 'campus_id' => $s->campus_id, 'intake_id' => $s->intake_id, 'gender' => $s->gender,
                'date' => ($s->termRecords->first()?->registered_at ?? $s->registered_at)?->format('Y-m-d'),
            ])->toBase();
    }
}
