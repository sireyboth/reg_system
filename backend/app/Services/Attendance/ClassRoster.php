<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Student;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Keeps a class list equal to the main student list, without anybody pressing a button:
 *
 *  - in: every registration of the class's campus, batch, shift (and majors / group when set) whose current
 *    year and semester are the class's and whose status in that semester is one of attendance.auto_statuses;
 *  - out: a student who changed shift, major, batch, campus or group, or is no longer Active in that semester.
 *
 * A student who leaves keeps their marks (left_on is set). Moving a batch to the next semester does not empty
 * the class: the student's status in the class's own semester is what counts. Students added by hand stay,
 * students removed by hand stay out, and a class whose term is over is left as it was.
 *
 * A class with auto_fill off is never touched here: the office picks its students (addByHand).
 */
class ClassRoster
{
    /** @return array{added: int, removed: int} */
    public function sync(AttendanceClass $class): array
    {
        if ($class->auto_fill === false) {
            return ['added' => 0, 'removed' => 0];
        }
        $today = AttendanceClass::localToday()->format('Y-m-d');
        $lastDay = ($class->makeup_ends_on ?? $class->ends_on)->format('Y-m-d');
        if ($today > $lastDay) {
            return ['added' => 0, 'removed' => 0];
        }

        [$enter, $stay] = $this->members($class);

        return DB::transaction(function () use ($class, $today, $enter, $stay) {
            $rows = DB::table('attendance_class_students')->where('attendance_class_id', $class->id)->lockForUpdate()->get()->keyBy('student_id');
            $now = now();

            $leaving = $rows->filter(fn ($r) => $r->left_on === null && ! $r->added_by_hand && ! isset($stay[$r->student_id]))->pluck('id');
            $returning = $rows->filter(fn ($r) => $r->left_on !== null && ! $r->removed_by_hand && isset($enter[$r->student_id]))->pluck('id');
            $new = array_values(array_diff(array_keys($enter), $rows->keys()->all()));

            foreach ($leaving->chunk(500) as $ids) {
                DB::table('attendance_class_students')->whereIn('id', $ids)->update(['left_on' => $today, 'updated_at' => $now]);
            }
            foreach ($returning->chunk(500) as $ids) {
                DB::table('attendance_class_students')->whereIn('id', $ids)->update(['left_on' => null, 'campus_transfer_id' => null, 'updated_at' => $now]);
            }
            // The first list counts from the term start; a name that appears later counts from that day on.
            $joined = $rows->isEmpty() && ! $class->sessions()->exists() ? $class->starts_on->format('Y-m-d') : $today;
            foreach (array_chunk($new, 500) as $chunk) {
                DB::table('attendance_class_students')->insertOrIgnore(array_map(fn ($id) => [
                    'attendance_class_id' => $class->id,
                    'student_id' => $id,
                    'added_by_hand' => false,
                    'joined_on' => $joined,
                    'created_at' => $now,
                    'updated_at' => $now,
                ], $chunk));
            }

            return ['added' => count($new) + $returning->count(), 'removed' => $leaving->count()];
        });
    }

    /**
     * Put chosen students on the list; the automatic update never takes them off again. An ID that is already
     * on the list through another registration is left out: one person, one line.
     *
     * @param  Collection<int, Student>  $students
     * @return int students put on the list
     */
    public function addByHand(AttendanceClass $class, Collection $students): int
    {
        return DB::transaction(function () use ($class, $students) {
            AttendanceClass::query()->whereKey($class->id)->lockForUpdate()->first(); // two people adding at once
            $listed = $class->students()->withTrashed()->get(['students.id', 'student_code'])
                ->mapWithKeys(fn ($s) => [mb_strtolower($s->student_code) => $s->id]);
            $add = $students->sortByDesc('id')->unique(fn ($s) => mb_strtolower($s->student_code))
                ->filter(fn ($s) => ($listed[mb_strtolower($s->student_code)] ?? $s->id) === $s->id);
            $now = now();
            foreach ($add->chunk(500) as $chunk) {
                // Attendance counts from the day the student is on the list; a student who comes back keeps the first day.
                DB::table('attendance_class_students')->upsert($chunk->map(fn ($s) => [
                    'attendance_class_id' => $class->id, 'student_id' => $s->id, 'added_by_hand' => true, 'removed_by_hand' => false,
                    'left_on' => null, 'campus_transfer_id' => null, 'joined_on' => AttendanceClass::localToday()->format('Y-m-d'), 'created_at' => $now, 'updated_at' => $now,
                ])->values()->all(), ['attendance_class_id', 'student_id'], ['added_by_hand', 'removed_by_hand', 'left_on', 'campus_transfer_id', 'updated_at']);
            }

            return $add->count();
        });
    }

    /**
     * Read straight from the table: the signed-in user's campus limit must not make students of the class
     * look as if they had left.
     *
     * @return array{0: array<int, true>, 1: array<int, true>} students to add, and students who may stay
     */
    private function members(AttendanceClass $class): array
    {
        $students = DB::table('students')
            ->whereNull('deleted_at')
            ->where('class_only', false)
            // Typed in by the office before the real record existed: one person, one line.
            ->whereNotIn('student_code', $class->students()->where('students.class_only', true)->pluck('student_code'))
            ->where('campus_id', $class->campus_id)
            ->where('batch_id', $class->batch_id)
            ->where('shift_id', $class->shift_id)
            ->when($class->majorIds(), fn ($q, $ids) => $q->whereIn('major_id', $ids))
            ->when($class->class_group_id, fn ($q, $id) => $q->where('class_group_id', $id))
            ->get(['id', 'current_year_level', 'current_semester']);

        // Status in the class's semester; the newest record wins, as in the monthly snapshot.
        $status = [];
        foreach ($students->pluck('id')->chunk(1000) as $ids) {
            $records = DB::table('student_term_records')->whereIn('student_id', $ids)
                ->where('year_level', $class->year_level)->where('semester', $class->semester)
                ->orderBy('id')->get(['student_id', 'status']);
            foreach ($records as $record) {
                $status[$record->student_id] = $record->status;
            }
        }

        $active = (array) config('students.monthly_report.active'); // who may stay
        $auto = (array) config('attendance.auto_statuses'); // who is added by itself
        $enter = $stay = [];
        foreach ($students as $s) {
            if (! in_array($status[$s->id] ?? null, $active, true)) {
                continue;
            }
            $stay[$s->id] = true;
            if (in_array($status[$s->id], $auto, true) && (int) $s->current_year_level === $class->year_level && (int) $s->current_semester === $class->semester) {
                $enter[$s->id] = true;
            }
        }

        return [$enter, $stay];
    }
}
