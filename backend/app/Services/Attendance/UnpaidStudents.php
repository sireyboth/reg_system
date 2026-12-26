<?php

namespace App\Services\Attendance;

use Illuminate\Support\Facades\DB;

/**
 * Who on a class list is Unpaid: the status of the student's *current* semester, as everywhere in the system
 * (never "PAID From ACC"). Read live, so a student can scan again as soon as the payment is recorded.
 */
class UnpaidStudents
{
    /**
     * @param  list<int>  $studentIds
     * @return array<int, true>
     */
    public static function among(array $studentIds): array
    {
        $latest = [];
        foreach (array_chunk($studentIds, 500) as $ids) {
            $rows = DB::table('student_term_records as t')
                ->join('students as s', fn ($j) => $j->on('s.id', '=', 't.student_id')
                    ->on('s.current_year_level', '=', 't.year_level')->on('s.current_semester', '=', 't.semester'))
                ->whereIn('t.student_id', $ids)->orderBy('t.id')->get(['t.student_id', 't.status']);
            foreach ($rows as $row) {
                $latest[$row->student_id] = $row->status; // the newest record wins
            }
        }
        $unpaid = (array) config('students.monthly_report.unpaid');

        return array_map(fn () => true, array_filter($latest, fn ($status) => in_array($status, $unpaid, true)));
    }
}
