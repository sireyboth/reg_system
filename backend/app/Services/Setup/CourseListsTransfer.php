<?php

namespace App\Services\Setup;

use App\Models\Batch;
use App\Models\Course;
use App\Models\Faculty;
use App\Models\FoundationCourse;
use App\Models\Major;
use App\Services\Courses\CourseImporter;

/**
 * The Courses and Foundation courses part of the Academic Setup export / import.
 *
 * Apart from the other lists because these rows have no English name: a course is matched by its
 * code, and a foundation row by batch + major + course. Batches, faculties and majors must be
 * imported first (AcademicSetupTransfer does that).
 */
class CourseListsTransfer
{
    /** @var array<string, array{created: int, updated: int, skipped: int}> */
    public array $stats = [];

    /** Rows that were left out: list of [list, name, message]. */
    public array $problems = [];

    public function export(): array
    {
        $courses = Course::query()->orderBy('code')->get()->map(fn (Course $c) => [
            'code' => $c->code,
            'title' => $c->title,
            'title_kh' => $c->title_kh,
            'credits' => $c->credits,
        ])->all();

        $batches = Batch::query()->get()->keyBy('id');
        $majors = Major::query()->with('faculty')->get()->keyBy('id');
        $ref = fn (object $model) => $model->code ?: $model->name_en;

        // Sorted by what is written, not by id: ids differ from one server to another.
        $foundation = FoundationCourse::query()->with('course')->get()->map(fn (FoundationCourse $f) => [
            'batch' => $ref($batches[$f->batch_id]),
            'major' => $ref($majors[$f->major_id]),
            'faculty' => $ref($majors[$f->major_id]->faculty),
            'course' => $f->course->code,
            'semester_no' => $f->semester_no,
            'is_oriented' => $f->is_oriented,
            'sort_order' => $f->sort_order,
        ])->sortBy(['batch', 'faculty', 'major', 'semester_no', 'sort_order', 'course'])->values()->all();

        return ['courses' => $courses, 'foundation_courses' => $foundation];
    }

    /** Same rule as the other lists: missing rows are added, existing ones change only with $overwrite. */
    public function import(array $data, bool $overwrite): void
    {
        $this->stats = [];
        $this->problems = [];

        $this->importCourses($data['courses'] ?? [], $overwrite);
        $this->importFoundation($data['foundation_courses'] ?? [], $overwrite);
    }

    private function importCourses(array $rows, bool $overwrite): void
    {
        $existing = $rows ? Course::query()->get()->keyBy('code') : collect();
        $importer = new CourseImporter;
        $seen = [];

        foreach ($rows as $row) {
            $code = Course::normalizeCode($row['code'] ?? null);
            $title = Course::normalizeTitle($row['title'] ?? null);
            $titleKh = Course::normalizeTitle($row['title_kh'] ?? null) ?: null;
            [$credits, $creditsProblem] = $importer->credits(isset($row['credits']) ? (string) $row['credits'] : null, $code);

            $problem = match (true) {
                $code === '' => 'Code is empty.',
                mb_strlen($code) > 30 => 'Code is longer than 30 characters.',
                $title === '' => 'Course has no title.',
                mb_strlen($title) > 255 || mb_strlen((string) $titleKh) > 255 => 'Title is longer than 255 characters.',
                isset($seen[$code]) => 'Code is in the file more than once.',
                default => $creditsProblem,
            };
            if ($problem) {
                $this->skip('courses', $code ?: $title, $problem);

                continue;
            }
            $seen[$code] = true;

            // A blank Khmer title in the file does not wipe the one typed here.
            $attributes = ['title' => $title, 'credits' => $credits] + ($titleKh ? ['title_kh' => $titleKh] : []);
            $course = $existing->get($code);
            if (! $course) {
                Course::create(['code' => $code, 'source' => Course::SOURCE_MANUAL, ...$attributes]);
                $this->count('courses', 'created');

                continue;
            }
            $this->save('courses', $course, $attributes, $overwrite);
        }
    }

    private function importFoundation(array $rows, bool $overwrite): void
    {
        if (! $rows) {
            return;
        }

        $courses = Course::query()->pluck('id', 'code');
        $batches = Batch::query()->get();
        $faculties = Faculty::query()->get();
        $majors = Major::query()->get();
        $existing = FoundationCourse::query()->get()->keyBy(fn (FoundationCourse $f) => "{$f->batch_id}-{$f->major_id}-{$f->course_id}");

        // Code first, then English name: how every Academic Setup reference is written.
        $find = function ($items, string $ref) {
            $byCode = $items->where('code', $ref);

            return $byCode->isNotEmpty() ? $byCode : $items->where('name_en', $ref);
        };

        foreach ($rows as $order => $row) {
            [$batchRef, $majorRef, $facultyRef] = [(string) ($row['batch'] ?? ''), (string) ($row['major'] ?? ''), (string) ($row['faculty'] ?? '')];
            $courseCode = Course::normalizeCode($row['course'] ?? null);
            $name = "{$batchRef} / {$majorRef} / {$courseCode}";

            $batch = $find($batches, $batchRef)->first();
            $faculty = $facultyRef === '' ? null : $find($faculties, $facultyRef)->first();
            // The same major name can exist under two faculties.
            $matches = $find($faculty ? $majors->where('faculty_id', $faculty->id) : $majors, $majorRef);
            $courseId = $courses[$courseCode] ?? null;
            $semester = (int) ($row['semester_no'] ?? 0);

            $problem = match (true) {
                ! $batch => "Batch \"{$batchRef}\" not found.",
                $facultyRef !== '' && ! $faculty => "Faculty \"{$facultyRef}\" not found.",
                $matches->isEmpty() => "Major \"{$majorRef}\" not found.",
                $matches->count() > 1 => "Major \"{$majorRef}\" is in more than one faculty; fill the Faculty column.",
                ! $courseId => "Course \"{$courseCode}\" not found.",
                ! in_array($semester, [1, 2], true) => 'Semester must be 1 or 2.',
                default => null,
            };
            if ($problem) {
                $this->skip('foundation_courses', $name, $problem);

                continue;
            }

            $key = ['batch_id' => $batch->id, 'major_id' => $matches->first()->id, 'course_id' => $courseId];
            $attributes = [
                'semester_no' => $semester,
                'is_oriented' => (bool) ($row['is_oriented'] ?? false),
                'sort_order' => min(max((int) ($row['sort_order'] ?? $order), 0), 65000),
            ];
            $id = implode('-', $key);
            if (! $existing->has($id)) {
                $existing[$id] = FoundationCourse::create($key + $attributes);
                $this->count('foundation_courses', 'created');

                continue;
            }
            $this->save('foundation_courses', $existing[$id], $attributes, $overwrite);
        }
    }

    private function save(string $list, Course|FoundationCourse $model, array $attributes, bool $overwrite): void
    {
        $model->fill($attributes);
        if ($overwrite && $model->isDirty()) {
            $model->save();
            $this->count($list, 'updated');
        } else {
            $this->count($list, 'skipped');
        }
    }

    private function skip(string $list, string $name, string $message): void
    {
        $this->count($list, 'skipped');
        $this->problems[] = [$list, $name, $message.' Row skipped.'];
    }

    private function count(string $list, string $result): void
    {
        $this->stats[$list] ??= ['created' => 0, 'updated' => 0, 'skipped' => 0];
        $this->stats[$list][$result]++;
    }
}
