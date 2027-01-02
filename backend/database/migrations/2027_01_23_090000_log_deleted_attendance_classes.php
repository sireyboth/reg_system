<?php

use App\Models\Attendance\AttendanceClass;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Classes deleted before the Audit Log recorded it: their line is written from who and when the class still holds. */
return new class extends Migration
{
    public function up(): void
    {
        $type = (new AttendanceClass)->getMorphClass();
        $logged = DB::table('activity_logs')->where('record_type', 'AttendanceClass')->where('event', 'deleted')->select('record_id');

        DB::table('attendance_classes')
            ->leftJoin('lecturers', 'lecturers.id', '=', 'attendance_classes.lecturer_id')
            ->whereNotNull('attendance_classes.deleted_at')
            ->whereNotIn('attendance_classes.id', $logged)
            ->orderBy('attendance_classes.id')
            ->get(['attendance_classes.*', 'lecturers.name_en as lecturer'])
            ->each(fn ($class) => DB::table('activity_logs')->insert([
                'subject_type' => $type,
                'subject_id' => $class->id,
                'record_type' => 'AttendanceClass',
                'record_id' => $class->id,
                'event' => 'deleted',
                'properties' => json_encode(['old' => [
                    'subject' => $class->subject, 'lecturer' => $class->lecturer, 'campus_id' => $class->campus_id,
                    'batch_id' => $class->batch_id, 'shift_id' => $class->shift_id, 'year_level' => $class->year_level,
                    'semester' => $class->semester, 'room' => $class->room,
                    'start_time' => substr($class->start_time, 0, 5), 'end_time' => substr($class->end_time, 0, 5),
                    'starts_on' => substr($class->starts_on, 0, 10), 'ends_on' => substr($class->ends_on, 0, 10),
                ]], JSON_UNESCAPED_UNICODE),
                'causer_id' => $class->deleted_by,
                'created_at' => $class->deleted_at,
            ]));
    }

    public function down(): void
    {
        // The lines are true history: nothing to undo.
    }
};
