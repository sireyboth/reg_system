<?php

namespace App\Services\Courses;

use App\Models\Course;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;

/**
 * One-time fill of the Courses catalogue from scores that were typed before it existed
 * (`php artisan courses:backfill`). Safe to run twice: existing courses are never changed, and only score rows
 * with no course yet are linked, so a second run finds nothing to do.
 */
class CourseBackfill
{
    /**
     * @return array{
     *   to_create: list<array{code: string, title: string, credits: float, rows: int}>,
     *   rows_to_link: int, existing_courses_used: int,
     *   conflicts: list<array{code: string, variants: list<array{title: string, credits: float, rows: int}>}>,
     *   created: int, linked: int
     * }
     */
    public function run(bool $dryRun): array
    {
        // Retakes copy the code and title of the attempt they replace, so every unlinked row can be counted as is.
        $groups = [];
        DB::table('certificate_subject_results')->whereNull('course_id')->whereNotNull('code')
            ->orderBy('id')->select('id', 'code', 'title', 'credits')
            ->each(function ($row) use (&$groups) {
                $code = Course::normalizeCode($row->code);
                if ($code !== '') {
                    $groups[$code][] = $row;
                }
            });
        ksort($groups);

        $existing = $groups ? Course::whereIn('code', array_keys($groups))->get()->keyBy('code') : collect();
        $report = ['to_create' => [], 'rows_to_link' => 0, 'existing_courses_used' => 0, 'conflicts' => [], 'created' => 0, 'linked' => 0];
        $newByCode = [];

        foreach ($groups as $code => $rows) {
            $report['rows_to_link'] += count($rows);
            $latest = end($rows); // highest id = most recently typed

            $variants = [];
            foreach ($rows as $r) {
                $key = mb_strtolower(Course::normalizeTitle($r->title)).'|'.(float) $r->credits;
                $variants[$key] ??= ['title' => Course::normalizeTitle($r->title), 'credits' => (float) $r->credits, 'rows' => 0];
                $variants[$key]['rows']++;
            }
            $titles = array_unique(array_map(fn ($v) => mb_strtolower($v['title']), $variants));
            $credits = array_unique(array_column($variants, 'credits'));
            if (count($titles) > 1 || count($credits) > 1) {
                $report['conflicts'][] = ['code' => $code, 'variants' => array_values($variants)];
            }

            if ($existing->has($code)) {
                $report['existing_courses_used']++;
            } else {
                $newCredits = (float) $latest->credits > 0 ? (float) $latest->credits : (float) config('students.grading.default_credits');
                $report['to_create'][] = ['code' => $code, 'title' => Course::normalizeTitle($latest->title), 'credits' => $newCredits, 'rows' => count($rows)];
                $newByCode[$code] = $report['to_create'][array_key_last($report['to_create'])];
            }
        }

        if ($dryRun || ! $groups) {
            return $report;
        }

        DB::transaction(function () use ($groups, $existing, $newByCode, &$report) {
            $courses = $existing->all();
            foreach ($newByCode as $code => $new) {
                $courses[$code] = Course::create([
                    'code' => $code, 'title' => $new['title'], 'credits' => $new['credits'],
                    'source' => Course::SOURCE_SCORE_INPUT, 'created_by' => null, 'updated_by' => null,
                ]);
                $report['created']++;
            }
            foreach ($groups as $code => $rows) {
                foreach (array_chunk(array_column($rows, 'id'), 500) as $ids) {
                    $report['linked'] += DB::table('certificate_subject_results')->whereIn('id', $ids)->whereNull('course_id')->update(['course_id' => $courses[$code]->id]);
                }
            }
            foreach ($report['conflicts'] as $c) {
                Log::warning('courses:backfill conflict', $c);
            }
        });

        return $report;
    }
}
