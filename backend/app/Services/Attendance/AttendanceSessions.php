<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Opening a class meeting (to show the QR code), closing it, and the lecturer's corrections. A meeting
 * has `periods_per_meeting` marks per student (2 for a weekend class, as on the registrar's sheet).
 */
class AttendanceSessions
{
    /**
     * Today's session of the class, opened (or opened again if it was closed). Its start and end come from
     * the class's start / end time on today's local date.
     */
    public function openToday(AttendanceClass $class, User $user): AttendanceSession
    {
        $tz = (string) config('attendance.timezone');
        $today = CarbonImmutable::now($tz)->startOfDay();
        $at = fn (string $time) => CarbonImmutable::parse($today->format('Y-m-d').' '.$time, $tz)->utc();

        return DB::transaction(function () use ($class, $user, $today, $at) {
            $session = AttendanceSession::query()->lockForUpdate()->firstOrNew([
                'attendance_class_id' => $class->id,
                'date' => $today->format('Y-m-d'),
            ]);
            if (! $session->exists) {
                $session->fill([
                    'starts_at' => $at($class->start_time),
                    'ends_at' => $at($class->end_time),
                    'code' => Str::lower(Str::random(12)),
                    'secret' => bin2hex(random_bytes(32)),
                ]);
            }
            $session->opened_at ??= now();
            $session->opened_by ??= $user->id;
            $session->closed_at = null;
            $session->save();

            return $session;
        });
    }

    /** Close: no more scans, and every period of every listed student with no mark yet is Unexcused (U). */
    public function close(AttendanceSession $session): AttendanceSession
    {
        DB::transaction(function () use ($session) {
            $session->update(['closed_at' => now()]);
            $periods = range(1, max(1, (int) $session->attendanceClass->periods_per_meeting));

            $marked = AttendanceRecord::query()->where('attendance_session_id', $session->id)->get(['student_id', 'period'])
                ->map(fn ($r) => "{$r->student_id}-{$r->period}")->flip();
            $listed = DB::table('attendance_class_students')->where('attendance_class_id', $session->attendance_class_id)->pluck('student_id');

            $now = now();
            $rows = [];
            foreach ($listed as $studentId) {
                foreach ($periods as $period) {
                    if (! isset($marked["{$studentId}-{$period}"])) {
                        $rows[] = [
                            'attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $period,
                            'status' => 'unexcused', 'source' => 'closed', 'created_at' => $now, 'updated_at' => $now,
                        ];
                    }
                }
            }
            foreach (array_chunk($rows, 500) as $chunk) {
                AttendanceRecord::query()->insert($chunk);
            }
        });

        return $session->refresh();
    }

    /**
     * A lecturer's mark for one student: one period, or every period of the meeting when $period is null
     * (e.g. U for a student who left after the break: period 2 only).
     */
    public function mark(AttendanceSession $session, int $studentId, string $status, ?int $period, ?string $note, User $user): void
    {
        $periods = $period !== null ? [$period] : range(1, max(1, (int) $session->attendanceClass->periods_per_meeting));

        DB::transaction(function () use ($session, $studentId, $status, $periods, $note, $user) {
            foreach ($periods as $p) {
                $record = AttendanceRecord::query()->firstOrNew(['attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $p]);
                // Any mark the lecturer gives is theirs ("set by ..."), even over a scan or a close-time U;
                // scanned_at and distance_m stay as the record of the scan itself.
                $record->fill(['status' => $status, 'note' => $note, 'changed_by' => $user->id, 'source' => 'manual']);
                $record->save();
            }
        });
    }
}
