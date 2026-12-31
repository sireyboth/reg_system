<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Student;
use App\Models\StudentSnapshot;
use Carbon\CarbonImmutable;

/**
 * Enrollment trends for management and marketing:
 *
 * - snapshots: every saved month's figures, in total and per study year (Y1 ... Y5), so the page can
 *   compare any two months, two calendar years or two study years;
 * - registrations: new registrations from the students' "Date Register", per day of one month (with the
 *   month before for comparison) and per month for this year and the two before.
 *
 * - by_batch: Active and Drop per batch in the latest saved month, next to how many students each batch
 *   registered (its intake), for the Active / Drop / New comparison chart.
 *
 * All follow the same filters (campus, batch, faculty, major, shift, degree) and the user's campuses.
 * Registrations are read live from the student list; the figures come from the saved months.
 */
class EnrollmentTrends
{
    public const STUDENT_FILTERS = ['campus_id', 'batch_id', 'faculty_id', 'major_id', 'shift_id', 'degree_type_id'];

    /**
     * @param  array<string, mixed>  $filters  STUDENT_FILTERS plus day_month ("YYYY-MM")
     * @param  list<int>|null  $campusIds
     */
    public function __construct(private array $filters, private ?array $campusIds) {}

    public function toArray(): array
    {
        return [
            'generated_at' => now()->toIso8601String(),
            'metrics' => MonthlyReport::metricList(),
            'snapshots' => $this->snapshots(),
            'registrations' => $this->registrations(),
            'by_batch' => $this->byBatch(),
            'filters' => (new MonthlyReport([], $this->campusIds))->filterOptions(),
        ];
    }

    /** Every saved month, oldest first: totals and per study year. */
    private function snapshots(): array
    {
        $snapshots = StudentSnapshot::query()->orderBy('month')->get(['id', 'month']);
        $report = new MonthlyReport(array_intersect_key($this->filters, array_flip(MonthlyReport::FILTERS)), $this->campusIds);
        $rows = collect($report->countRows($snapshots->pluck('id')->all(), ['year_level']))->groupBy('student_snapshot_id');

        return $snapshots->map(function (StudentSnapshot $s) use ($rows) {
            $byYear = [];
            $total = array_fill_keys(array_keys(MonthlyReport::METRICS), 0);
            $female = $total;
            $femaleByYear = [];
            foreach ($rows[$s->id] ?? [] as $row) {
                $byYear[$row['year_level'] === null ? 'none' : (string) $row['year_level']] = $row['values'];
                $femaleByYear[$row['year_level'] === null ? 'none' : (string) $row['year_level']] = $row['female'];
                foreach ($row['values'] as $metric => $n) {
                    $total[$metric] += $n;
                    $female[$metric] += $row['female'][$metric];
                }
            }

            return ['month' => $s->month, 'label' => MonthlyReport::label($s->month), 'values' => $total, 'by_year_level' => (object) $byYear, 'female' => $female, 'female_by_year_level' => (object) $femaleByYear];
        })->all();
    }

    /** New registrations by day (one month and the one before) and by month (three calendar years). */
    private function registrations(): array
    {
        $month = CarbonImmutable::createFromFormat('!Y-m', $this->filters['day_month'] ?? now()->format('Y-m'));
        $previous = $month->subMonth();
        $firstYear = $month->year - 2;

        $dates = $this->students()
            ->whereNotNull('registered_at')
            ->whereDate('registered_at', '>=', min($previous, CarbonImmutable::create($firstYear, 1, 1)))
            ->whereDate('registered_at', '<=', max($month->endOfMonth(), CarbonImmutable::create($month->year, 12, 31)))
            ->pluck('registered_at')
            ->map(fn ($d) => CarbonImmutable::parse($d));

        $perDay = $dates->countBy(fn ($d) => $d->format('Y-m-d'));
        $perMonth = $dates->countBy(fn ($d) => $d->format('Y-m'));
        $byDay = fn (CarbonImmutable $m) => array_map(fn ($day) => (int) ($perDay[$m->setDay($day)->format('Y-m-d')] ?? 0), range(1, $m->daysInMonth));

        return [
            'month' => $month->format('Y-m'),
            'month_label' => $month->format('F Y'),
            'previous_label' => $previous->format('F Y'),
            'days' => $byDay($month),
            'previous_days' => $byDay($previous),
            'years' => collect(range($firstYear, $month->year))->map(fn ($year) => [
                'year' => $year,
                'months' => array_map(fn ($m) => (int) ($perMonth[sprintf('%d-%02d', $year, $m)] ?? 0), range(1, 12)),
            ])->all(),
        ];
    }

    /** Per batch: Active and Drop in the latest saved month, and registrations (the batch's intake). */
    private function byBatch(): array
    {
        $snapshot = StudentSnapshot::query()->orderByDesc('month')->first(['id', 'month']);
        $report = new MonthlyReport(array_intersect_key($this->filters, array_flip(MonthlyReport::FILTERS)), $this->campusIds);
        $counts = $snapshot ? collect($report->countRows([$snapshot->id], ['batch_id']))->keyBy(fn ($r) => $r['batch_id'] ?? 0) : collect();
        $intake = $this->students()->toBase()->selectRaw('batch_id, count(*) as n')->groupBy('batch_id')->pluck('n', 'batch_id');

        $rows = Batch::query()->ordered()->get()
            ->map(fn (Batch $b) => [
                'id' => $b->id,
                'label' => $b->code ?: $b->name_en,
                'active' => (int) ($counts[$b->id]['values']['active'] ?? 0),
                'drop' => (int) ($counts[$b->id]['values']['drop'] ?? 0),
                'female_active' => (int) ($counts[$b->id]['female']['active'] ?? 0),
                'female_drop' => (int) ($counts[$b->id]['female']['drop'] ?? 0),
                'new' => (int) ($intake[$b->id] ?? 0),
            ])
            // Only batches with something to show.
            ->filter(fn ($r) => $r['active'] + $r['drop'] + $r['new'] > 0)
            ->values()->all();

        return [
            'month' => $snapshot?->month,
            'month_label' => $snapshot ? MonthlyReport::label($snapshot->month) : null,
            'rows' => $rows,
        ];
    }

    private function students()
    {
        $query = Student::query()->filter(array_intersect_key($this->filters, array_flip(self::STUDENT_FILTERS)));
        if ($degreeIds = MonthlyReport::degreeIds()) {
            $query->where(fn ($q) => $q->whereIn('degree_type_id', $degreeIds)->orWhereNull('degree_type_id'));
        }

        return $query;
    }
}
