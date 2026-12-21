<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Student;
use Illuminate\Support\Facades\DB;

/**
 * Fills a class list from the main student list: every registration of the class's campus, batch, shift
 * (and major / group when set) in the class's year and semester whose current semester status is Active
 * (config students.monthly_report.active, the same Active as the reports). Students already on the list
 * stay; students added by hand stay too. Nobody is removed automatically.
 */
class ClassRoster
{
    /** @return int how many students were added */
    public function fill(AttendanceClass $class): int
    {
        $candidates = Student::query()
            ->where('campus_id', $class->campus_id)
            ->where('batch_id', $class->batch_id)
            ->where('shift_id', $class->shift_id)
            ->where('current_year_level', $class->year_level)
            ->where('current_semester', $class->semester)
            ->when($class->major_id, fn ($q) => $q->where('major_id', $class->major_id))
            ->when($class->class_group_id, fn ($q) => $q->where('class_group_id', $class->class_group_id))
            ->pluck('id')
            ->all();

        $active = $this->activeIds($candidates);
        $existing = DB::table('attendance_class_students')->where('attendance_class_id', $class->id)->pluck('student_id')->all();
        $new = array_values(array_diff($active, $existing));

        $now = now();
        foreach (array_chunk($new, 500) as $chunk) {
            DB::table('attendance_class_students')->insert(array_map(fn ($id) => [
                'attendance_class_id' => $class->id,
                'student_id' => $id,
                'added_by_hand' => false,
                'created_at' => $now,
                'updated_at' => $now,
            ], $chunk));
        }

        return count($new);
    }

    /**
     * Of these students, those whose current semester status is Active: the newest term record of their
     * current year level and semester, as in the monthly snapshot.
     *
     * @param  list<int>  $ids
     * @return list<int>
     */
    private function activeIds(array $ids): array
    {
        $activeCodes = (array) config('students.monthly_report.active');
        $status = [];
        foreach (array_chunk($ids, 1000) as $chunk) {
            $rows = DB::table('student_term_records as t')
                ->join('students as s', 's.id', '=', 't.student_id')
                ->whereIn('t.student_id', $chunk)
                ->whereColumn('t.year_level', 's.current_year_level')
                ->whereColumn('t.semester', 's.current_semester')
                ->orderBy('t.id')
                ->get(['t.student_id', 't.status']);
            foreach ($rows as $row) {
                $status[$row->student_id] = $row->status; // later ids overwrite earlier ones
            }
        }

        return array_values(array_map('intval', array_keys(array_filter($status, fn ($s) => in_array($s, $activeCodes, true)))));
    }
}
