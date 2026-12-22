<?php

namespace App\Services\Courses;

use App\Models\Course;
use App\Models\User;

/**
 * Step "find or create course" of saving scores. Every typed course (code + title + credits) is looked up by its
 * normalized code:
 *  - not found: the course is created (source = score_input);
 *  - found: nothing is created or changed, the score row is only linked. A title that differs from the saved one
 *    is NEVER written over it (titles change only on the Courses page); the difference is returned as a notice.
 *
 * Call it inside the same DB transaction as the score save, so a failed save leaves no course behind.
 */
class CourseResolver
{
    /**
     * @param  array<int, list<array>>  $semesters  semester_no => rows, as validated by the controller
     * @param  array<int, array>  $storedRows  stored rows by id (code, title) of the record being edited: a row that is
     *                                         unchanged since it was saved gets linked without a notice
     * @return array{semesters: array<int, list<array>>, created: list<string>, notices: list<array{code: string, saved_title: string, pasted_title: string}>}
     */
    public function resolve(array $semesters, ?User $user, array $storedRows = []): array
    {
        $codes = [];
        foreach ($semesters as $rows) {
            foreach ($rows as $row) {
                if ($this->isCourseRow($row)) {
                    $codes[Course::normalizeCode($row['code'])] = true;
                }
            }
        }

        // One query for every code on the page, never one per row.
        $courses = $codes ? Course::whereIn('code', array_keys($codes))->get()->keyBy('code') : collect();
        $created = [];
        $notices = [];

        foreach ($semesters as $no => $rows) {
            foreach ($rows as $i => $row) {
                if (! $this->isCourseRow($row)) {
                    $semesters[$no][$i]['course_id'] = null;

                    continue;
                }

                $code = Course::normalizeCode($row['code']);
                $course = $courses->get($code);

                if (! $course) {
                    [$course, $wasCreated] = $this->createOnce($code, $row, $user);
                    $courses->put($code, $course);
                    if ($wasCreated) {
                        $created[] = $code;
                        $semesters[$no][$i]['course_id'] = $course->id;

                        continue;
                    }
                }

                // Same typed text as already stored on this row: not a new paste, so no notice.
                $stored = isset($row['id']) ? ($storedRows[(int) $row['id']] ?? null) : null;
                $unchanged = $stored && Course::normalizeCode($stored['code']) === $code && Course::sameTitle($stored['title'], $row['title']);

                if (! $unchanged && ! Course::sameTitle($course->title, $row['title'])) {
                    $notices[$code.'|'.mb_strtolower(Course::normalizeTitle($row['title']))] = [
                        'code' => $code, 'saved_title' => $course->title, 'pasted_title' => Course::normalizeTitle($row['title']),
                    ];
                }
                $semesters[$no][$i]['course_id'] = $course->id;
            }
        }

        return ['semesters' => $semesters, 'created' => array_values(array_unique($created)), 'notices' => array_values($notices)];
    }

    /**
     * A retake takes its code and title from the attempt it replaces (the save step copies them and the course link),
     * and a row without a code has no course to point at.
     */
    private function isCourseRow(array $row): bool
    {
        return empty($row['retake_of_id']) && Course::normalizeCode($row['code'] ?? '') !== '';
    }

    /**
     * Creates the course, or returns the one another request created a moment ago. createOrFirst uses a savepoint
     * around the insert, so the unique-index error of a double click / second user does not poison the transaction.
     *
     * @return array{0: Course, 1: bool} the course and whether THIS call created it
     */
    private function createOnce(string $code, array $row, ?User $user): array
    {
        $credits = (float) ($row['credits'] ?? 0);
        $course = Course::createOrFirst(['code' => $code], [
            'title' => Course::normalizeTitle($row['title']),
            'credits' => $credits > 0 ? $credits : config('students.grading.default_credits'),
            'source' => Course::SOURCE_SCORE_INPUT,
            'created_by' => $user?->id,
            'updated_by' => $user?->id,
        ]);

        return [$course, $course->wasRecentlyCreated];
    }
}
