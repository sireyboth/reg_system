<?php

namespace App\Services\Reports;

use App\Models\StudentSnapshot;

/**
 * The Faculty Report month by month, from the saved months: studying and dropped per faculty and major.
 * Counted by MonthlyReport itself, so the figures are the same as on the Monthly Report page.
 */
class FacultyMonths
{
    /**
     * @param  array<string, mixed>  $filters  campus, faculty, major, shift, batch and degree type ids
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function toArray(array $filters, ?array $campusIds): array
    {
        $saved = StudentSnapshot::query()->orderBy('month')->pluck('month', 'id');
        $report = new MonthlyReport(array_filter($filters), $campusIds);

        return [
            'months' => $saved->map(fn (string $month) => ['month' => $month, 'label' => MonthlyReport::label($month)])->values()->all(),
            'rows' => array_map(fn (array $r) => [
                'month' => $saved[$r['student_snapshot_id']],
                'faculty_id' => $r['faculty_id'],
                'major_id' => $r['major_id'],
                // [all students, female students]
                'studying' => [$r['values']['active'], $r['female']['active']],
                'dropped' => [$r['values']['drop'], $r['female']['drop']],
            ], $report->countRows($saved->keys()->all(), ['faculty_id', 'major_id'])),
        ];
    }
}
