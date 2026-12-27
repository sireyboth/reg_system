<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use Illuminate\Support\Facades\DB;

/** Days the office let the lecturer mark by hand, each with the lecturer's reason. */
class ManualUnlocks
{
    public static function reason(AttendanceClass $class, string $date): ?string
    {
        return DB::table('attendance_manual_unlocks')->where('attendance_class_id', $class->id)->whereDate('date', $date)->value('reason');
    }

    /** @return list<array{date: string, reason: string}> */
    public static function of(AttendanceClass $class): array
    {
        return DB::table('attendance_manual_unlocks')->where('attendance_class_id', $class->id)->orderBy('date')->get(['date', 'reason'])
            ->map(fn ($r) => ['date' => substr((string) $r->date, 0, 10), 'reason' => $r->reason])->all();
    }

    public static function allow(AttendanceClass $class, string $date, string $reason, int $userId): void
    {
        DB::table('attendance_manual_unlocks')->upsert(
            [['attendance_class_id' => $class->id, 'date' => $date, 'reason' => $reason, 'allowed_by' => $userId, 'created_at' => now(), 'updated_at' => now()]],
            ['attendance_class_id', 'date'], ['reason', 'allowed_by', 'updated_at'],
        );
    }

    public static function remove(AttendanceClass $class, string $date): void
    {
        DB::table('attendance_manual_unlocks')->where('attendance_class_id', $class->id)->whereDate('date', $date)->delete();
    }
}
