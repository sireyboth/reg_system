<?php

namespace App\Services\Reports;

use App\Models\DegreeType;
use App\Models\Major;

/**
 * Figures for the printed "Students by Faculty and Major" pages, read live from the main list. Only counts
 * leave here, never a student; the page adds them up.
 *
 *  - history: each batch by study year. Studying: the status of the year's first recorded semester is an
 *    active one. Dropped: a semester of that year has a drop status (counted once for the year). Start: either
 *    of the two, each student once; Drop % is worked out from it.
 *  - now: the current semester only. Unpaid is part of Studying.
 */
class FacultyMajorSheet
{
    /** @param  array<string, mixed>  $filters  faculty_id, campus_id, major_id, shift_id, batch_id */
    public function __construct(private array $filters = []) {}

    public function toArray(): array
    {
        $config = config('students.monthly_report');
        $active = array_flip((array) $config['active']);
        $drop = array_flip((array) $config['drop']);
        $unpaid = array_flip((array) $config['unpaid']);
        $years = (int) config('students.sheet_year_levels', 5);

        ['students' => $students, 'records' => $records, 'names' => $names, 'facultyOf' => $facultyOf] = (new EnrollmentByYear($this->filters))->load();

        $history = [];
        $now = [];
        // Adds one student to the row of `$rows` described by `$key`.
        $count = function (array &$rows, array $key, bool $female): void {
            $id = implode('|', $key);
            $rows[$id] ??= [...$key, 'n' => 0, 'female' => 0];
            $rows[$id]['n']++;
            $rows[$id]['female'] += (int) $female;
        };

        foreach ($students as $s) {
            $female = $s->gender === 'F';
            $who = [
                'batch_id' => (int) $s->batch_id, 'major_id' => (int) $s->major_id,
                'campus_id' => (int) $s->campus_id, 'shift_id' => (int) $s->shift_id,
                'degree_type_id' => (int) $s->degree_type_id,
            ];
            $mine = $records[$s->id] ?? [];

            foreach (range(1, $years) as $year) {
                $semesters = array_values(array_filter([$mine["{$year}-1"] ?? null, $mine["{$year}-2"] ?? null]));
                if ($semesters === []) {
                    continue;
                }
                $studied = isset($active[$semesters[0]]);
                $left = array_intersect_key(array_flip($semesters), $drop) !== [];
                if ($studied) {
                    $count($history, [...$who, 'year' => $year, 'kind' => 'active'], $female);
                }
                if ($left) {
                    $count($history, [...$who, 'year' => $year, 'kind' => 'drop'], $female);
                }
                if ($studied || $left) {
                    $count($history, [...$who, 'year' => $year, 'kind' => 'start'], $female);
                }
            }

            $status = $mine["{$s->current_year_level}-{$s->current_semester}"] ?? null;
            if ($status === null) {
                continue;
            }
            // A student further on than the sheet counts in the last year.
            $year = min(max((int) $s->current_year_level, 1), $years);
            if (isset($active[$status])) {
                $count($now, [...$who, 'year' => $year, 'kind' => 'active'], $female);
            }
            if (isset($drop[$status])) {
                $count($now, [...$who, 'year' => $year, 'kind' => 'drop'], $female);
            }
            if (isset($unpaid[$status])) {
                $count($now, [...$who, 'year' => $year, 'kind' => 'unpaid'], $female);
            }
        }

        $list = fn (string $group) => collect($names[$group])->map(fn ($label, $id) => ['id' => $id, 'label' => $label])->values()->all();

        // Faculties in the Academic Setup order, majors inside them by name.
        $rank = EnrollmentByYear::facultyColours();
        $codes = Major::query()->pluck('code', 'id');
        $majors = collect($names['major'])
            ->map(fn ($label, $id) => ['id' => $id, 'label' => $label, 'code' => $codes[$id] ?: MajorDetailReport::initials($label), 'faculty_id' => $facultyOf[$id] ?? null])
            ->sortBy(fn (array $m) => $rank[$m['faculty_id']]['rank'] ?? PHP_INT_MAX)
            ->values()->all();

        return [
            'generated_on' => now()->format('Y-m-d'),
            'faculties' => $list('faculty'),
            'majors' => $majors,
            'campuses' => $list('campus'),
            'shifts' => $list('shift'),
            'batches' => $list('batch'),
            // In the configured column order: Bachelor, then Associate.
            'degrees' => DegreeType::query()->whereIn('id', MonthlyReport::degreeIds())->get(['id', 'name_en', 'code'])
                ->sortBy(fn ($d) => array_search($d->id, MonthlyReport::degreeIds()))->values()
                ->map(fn ($d) => ['id' => $d->id, 'label' => $d->name_en, 'code' => $d->code])->all(),
            'detail_from_batch' => (string) $config['detail_from_batch'],
            'history' => array_values($history),
            'now' => array_values($now),
        ];
    }
}
