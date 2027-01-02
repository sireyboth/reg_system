<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Faculty;
use App\Models\Major;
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

    /**
     * One saved month, and optionally one to compare it with, per batch and major: for the printed pages.
     * Without a month it takes the latest saved one.
     *
     * @param  array<string, mixed>  $filters  campus, faculty, major, shift and batch ids
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function compare(array $filters, ?array $campusIds, ?string $month, ?string $base): array
    {
        $saved = StudentSnapshot::query()->orderBy('month')->pluck('month', 'id');
        $month = $saved->contains($month) ? $month : $saved->last();
        $base = $base !== $month && $saved->contains($base) ? $base : null;
        $ids = $saved->filter(fn (string $m) => $m === $month || $m === $base)->keys()->all();
        $rows = collect((new MonthlyReport(array_filter($filters), $campusIds))->countRows($ids, ['batch_id', 'major_id']));

        $rank = EnrollmentByYear::facultyColours();
        $majors = Major::query()->whereIn('id', $rows->pluck('major_id')->filter()->unique())->orderBy('name_en')->get()
            ->sortBy(fn (Major $m) => $rank[$m->faculty_id]['rank'] ?? PHP_INT_MAX)
            ->map(fn (Major $m) => ['id' => $m->id, 'label' => $m->name_en, 'code' => $m->code ?: MajorDetailReport::initials($m->name_en), 'faculty_id' => $m->faculty_id])
            ->values()->all();
        $batches = Batch::query()->whereIn('id', $rows->pluck('batch_id')->filter()->unique())->get()
            ->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?: $b->name_en])
            ->sort(fn (array $a, array $b) => strnatcasecmp($a['label'], $b['label']))->values()->all();

        return [
            'months' => $saved->values()->map(fn (string $m) => ['month' => $m, 'label' => MonthlyReport::label($m)])->all(),
            'month' => $month,
            'base' => $base,
            'majors' => $majors,
            'batches' => $batches,
            'faculties' => Faculty::query()->ordered()->get()->map(fn (Faculty $f) => ['id' => $f->id, 'label' => $f->name_en])->all(),
            'rows' => $rows->map(fn (array $r) => [
                'month' => $saved[$r['student_snapshot_id']],
                'batch_id' => (int) $r['batch_id'],
                'major_id' => (int) $r['major_id'],
                // [all students, female students]
                'active' => [$r['values']['active'], $r['female']['active']],
                'drop' => [$r['values']['drop'], $r['female']['drop']],
                'unpaid' => [$r['values']['unpaid'], $r['female']['unpaid']],
            ])->all(),
        ];
    }
}
