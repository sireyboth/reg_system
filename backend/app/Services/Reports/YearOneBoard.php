<?php

namespace App\Services\Reports;

use App\Models\AppSetting;
use App\Models\Attendance\AttendanceClass;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Intake;
use App\Models\Student;
use Illuminate\Support\Collection;

/**
 * The registrar's "students who paid to enter Year 1" board for one batch, campus by campus.
 *
 * Paid = the Y1S1 semester status is active and not Unpaid (the monthly report's rule). Only Bachelor and
 * Associate, as on the other reports. Today = of those, the ones whose Date Register is today.
 * Earlier batches are counted the same way, unless the office typed the figure (old data may be incomplete).
 * The plan (target) and the enrolment dates are typed by the office and kept per batch.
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

    public function toArray(): array
    {
        // "B9" comes before "B10": by the number in the code, newest first.
        $batches = Batch::query()->get()->sortByDesc(fn (Batch $b) => (int) preg_replace('/\D/', '', (string) ($b->code ?: $b->name_en)))->values();
        $batch = $batches->firstWhere('id', $this->batchId) ?? $batches->first();
        $options = $batches->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?: $b->name_en])->all();
        $today = AttendanceClass::localToday()->format('Y-m-d');
        if (! $batch) {
            return ['batch_id' => null, 'batch_label' => null, 'batches' => $options, 'today' => $today, 'campuses' => []];
        }

        $previous = $batches->slice($batches->search(fn (Batch $b) => $b->is($batch)) + 1, (int) config('students.daily_statistics.previous_batches'))->values();
        $paid = $this->paid([$batch->id, ...$previous->pluck('id')->all()]);
        $current = $paid->where('batch_id', $batch->id);
        $settings = self::settings($batch->id);

        $campuses = Campus::query()
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->orderBy('sort_order')->orderBy('id')->get()
            // A campus with no student in any of these batches and no plan would be an empty column.
            ->filter(fn (Campus $c) => $paid->contains('campus_id', $c->id) || isset($settings['targets'][$c->id]))
            ->values();
        $ids = $campuses->pluck('id')->all();

        /** One row of the board: a figure per campus, and their total. */
        $row = function (callable $value) use ($ids): array {
            $values = collect($ids)->mapWithKeys(fn ($id) => [$id => $value($id)]);

            $known = $values->filter(fn ($v) => $v !== null);

            return ['values' => $values->all(), 'total' => $known->isEmpty() ? null : $known->sum()];
        };
        $count = fn (Collection $list) => $row(fn ($campus) => $list->where('campus_id', $campus)->count());

        $target = $row(fn ($id) => $settings['targets'][$id] ?? null);
        $total = $count($current);
        $percent = fn (int|float $have, int|float|null $plan) => $plan ? round($have / $plan * 100, 2) : null;

        $intakes = Intake::query()->whereIn('id', $current->pluck('intake_id')->filter()->unique())->orderBy('sort_order')->orderBy('name_en')->get()
            ->map(fn (Intake $i) => ['label' => $i->name_en, ...$count($current->where('intake_id', $i->id))])->values()->all();
        if ($current->whereNull('intake_id')->isNotEmpty()) {
            $intakes[] = ['label' => 'No intake', ...$count($current->whereNull('intake_id'))];
        }

        return [
            'batch_id' => $batch->id,
            'batch_label' => $batch->code ?: $batch->name_en,
            'batches' => $options,
            'today' => $today,
            'campuses' => $campuses->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en, 'label_kh' => $c->name_kh])->all(),
            'paid_today' => $count($current->where('date', $today)),
            'target' => $target,
            'percent' => [
                'values' => collect($ids)->mapWithKeys(fn ($id) => [$id => $percent($total['values'][$id], $target['values'][$id])])->all(),
                // Against the campuses that have a plan only, so a campus without one does not inflate it.
                'total' => $percent(collect($total['values'])->filter(fn ($v, $id) => $target['values'][$id] !== null)->sum(), $target['total']),
            ],
            'intakes' => $intakes,
            'total' => ['label' => $batch->code ?: $batch->name_en, 'year' => $batch->start_year, ...$total],
            'previous' => $previous->map(function (Batch $b) use ($row, $paid, $settings) {
                $typed = $settings['previous'][$b->id] ?? [];
                $list = $paid->where('batch_id', $b->id);

                return [
                    'batch_id' => $b->id, 'label' => $b->code ?: $b->name_en, 'year' => $b->start_year,
                    'typed' => array_map('intval', array_keys($typed)),
                    // A batch with no Year 1 record at all was never loaded: a dash, not a zero.
                    ...$row(fn ($campus) => $typed[$campus] ?? ($list->isEmpty() ? null : $list->where('campus_id', $campus)->count())),
                ];
            })->all(),
            'dates' => $settings['dates'] ?? [],
        ];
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
            ->get(['id', 'batch_id', 'campus_id', 'intake_id', 'registered_at'])
            ->map(fn (Student $s) => [
                'batch_id' => $s->batch_id, 'campus_id' => $s->campus_id, 'intake_id' => $s->intake_id,
                'date' => ($s->termRecords->first()?->registered_at ?? $s->registered_at)?->format('Y-m-d'),
            ])->toBase();
    }
}
