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
 * A class day: opening it to show the QR code, closing it, adding one by hand when the QR code was forgotten,
 * and the lecturer's corrections. A day has `periods_per_meeting` marks per student.
 */
class AttendanceSessions
{
    public function __construct(private SessionClock $clock) {}

    /** Today's session of the class, opened (or opened again if it was closed). */
    public function openToday(AttendanceClass $class, User $user): AttendanceSession
    {
        $session = DB::transaction(function () use ($class, $user) {
            $session = $this->find($class, AttendanceClass::localToday()->format('Y-m-d'));
            $session->opened_at ??= now();
            $session->opened_by ??= $user->id;
            $session->closed_at = null;
            $session->save();

            return $session;
        });
        $session->setRelation('attendanceClass', $class);
        $this->clock->tick($session); // Late counts from here

        return $session;
    }

    /** A past (or today's) class day without a QR code, to mark by hand. An existing day is returned as it is. */
    public function addByHand(AttendanceClass $class, string $date, User $user): AttendanceSession
    {
        return DB::transaction(function () use ($class, $date, $user) {
            $session = $this->find($class, $date);
            if (! $session->exists) {
                $session->fill(['opened_by' => $user->id, 'closed_at' => now()])->save();
            }

            return $session;
        });
    }

    /**
     * Close: no more scans, and U for every listed student with no mark in the periods whose QR code was shown.
     * A period that never started (closed after the first half) gets no marks, so nobody is marked absent for it.
     */
    public function close(AttendanceSession $session): AttendanceSession
    {
        DB::transaction(function () use ($session) {
            $session->update(['closed_at' => now()]);
            $this->fillEmpty($session, 'unexcused', $this->clock->started($session) ?: [1], 'closed', null);
        });

        return $session->refresh();
    }

    /** The same mark for every student who has none yet, e.g. everyone Present after a forgotten QR code. */
    public function markRest(AttendanceSession $session, string $status, ?int $period, User $user): void
    {
        $periods = $period !== null ? [$period] : range(1, $this->clock->periods($session));
        DB::transaction(fn () => $this->fillEmpty($session, $status, $periods, 'manual', $user));
    }

    /**
     * A lecturer's mark for one student: one period, or every period of the day when $period is null.
     */
    public function mark(AttendanceSession $session, int $studentId, string $status, ?int $period, ?string $note, User $user): void
    {
        $periods = $period !== null ? [$period] : range(1, $this->clock->periods($session));

        DB::transaction(function () use ($session, $studentId, $status, $periods, $note, $user) {
            foreach ($periods as $p) {
                $record = AttendanceRecord::query()->firstOrNew(['attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $p]);
                // Any mark the lecturer gives is theirs ("set by ..."), even over a scan or a close-time U;
                // scanned_at stays as the record of the scan itself.
                $record->fill(['status' => $status, 'note' => $note, 'changed_by' => $user->id, 'source' => 'manual']);
                $record->save();
            }
        });
    }

    /** The session of a date, or a new unsaved one with the class's times on that local date. */
    private function find(AttendanceClass $class, string $date): AttendanceSession
    {
        $tz = (string) config('attendance.timezone');
        $at = fn (string $time) => CarbonImmutable::parse($date.' '.$time, $tz)->utc();
        $session = AttendanceSession::query()->lockForUpdate()->firstOrNew(['attendance_class_id' => $class->id, 'date' => $date]);
        if (! $session->exists) {
            $session->fill([
                'starts_at' => $at($class->start_time),
                'ends_at' => $at($class->end_time),
                'code' => Str::lower(Str::random(12)),
                'secret' => bin2hex(random_bytes(32)),
            ]);
        }

        return $session;
    }

    /** @param  list<int>  $periods */
    private function fillEmpty(AttendanceSession $session, string $status, array $periods, string $source, ?User $user): void
    {
        $marked = AttendanceRecord::query()->where('attendance_session_id', $session->id)->get(['student_id', 'period'])
            ->map(fn ($r) => "{$r->student_id}-{$r->period}")->flip();
        // Only students who were already in the class that day.
        $listed = DB::table('attendance_class_students')->where('attendance_class_id', $session->attendance_class_id)
            ->whereNull('left_on')
            ->where(fn ($q) => $q->whereNull('joined_on')->orWhere('joined_on', '<=', $session->date))
            ->pluck('student_id');

        $now = now();
        $rows = [];
        foreach ($listed as $studentId) {
            foreach ($periods as $period) {
                if (! isset($marked["{$studentId}-{$period}"])) {
                    $rows[] = [
                        'attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $period,
                        'status' => $status, 'source' => $source, 'changed_by' => $user?->id, 'created_at' => $now, 'updated_at' => $now,
                    ];
                }
            }
        }
        foreach (array_chunk($rows, 500) as $chunk) {
            AttendanceRecord::query()->insertOrIgnore($chunk); // a scan arriving at this moment keeps its mark
        }
    }
}
