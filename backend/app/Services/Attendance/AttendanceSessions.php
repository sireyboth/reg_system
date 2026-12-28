<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * A class day: opening it to show the QR code, closing it, adding one by hand when the QR code was forgotten,
 * and the lecturer's corrections. A day has `periods_per_meeting` marks per student.
 */
class AttendanceSessions
{
    public function __construct(private SessionClock $clock) {}

    /**
     * Today's session of the class, opened (or opened again if it was closed).
     *
     * @param  array{kind: ?string, kind_note: ?string}  $day  for a new day only
     */
    public function openToday(AttendanceClass $class, User $user, array $day): AttendanceSession
    {
        $session = DB::transaction(function () use ($class, $user, $day) {
            $session = $this->find($class, AttendanceClass::localToday()->format('Y-m-d'), $day);
            // Saved by hand earlier, shown as a QR code only now: keep what changed.
            if ($session->exists && $session->opened_at === null && $day['kind'] !== null) {
                $session->fill($day);
            }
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
    public function addByHand(AttendanceClass $class, string $date, User $user, array $day): AttendanceSession
    {
        return DB::transaction(function () use ($class, $date, $user, $day) {
            $session = $this->find($class, $date, $day);
            if (! $session->exists) {
                $session->fill(['opened_by' => $user->id, 'closed_at' => now()])->save();
            }

            return $session;
        });
    }

    /**
     * Correct the date of a class day, or what kind of day it was. The marks stay as they are.
     *
     * @param  array{kind: ?string, kind_note: ?string}  $day
     */
    public function changeDay(AttendanceSession $session, string $date, array $day): void
    {
        DB::transaction(function () use ($session, $date, $day) {
            $class = AttendanceClass::query()->lockForUpdate()->findOrFail($session->attendance_class_id);
            if ($date !== $session->date) {
                if ($class->sessions()->where('date', $date)->exists()) {
                    throw ValidationException::withMessages(['date' => ['This class already has attendance on that day.']]);
                }
                $session->fill(['date' => $date, ...$this->times($class, $date)]);
            }
            $session->fill($day)->save();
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
    private function find(AttendanceClass $class, string $date, array $day): AttendanceSession
    {
        $session = AttendanceSession::query()->lockForUpdate()->firstOrNew(['attendance_class_id' => $class->id, 'date' => $date]);
        if (! $session->exists) {
            $this->requireRoom($class);
            $session->fill([
                ...$this->times($class, $date),
                ...$day,
                'code' => Str::lower(Str::random(12)),
                'secret' => bin2hex(random_bytes(32)),
            ]);
        }

        return $session;
    }

    /** The list holds a semester's sessions and no more, whether the day is a normal, make-up or substitute one. */
    private function requireRoom(AttendanceClass $class): void
    {
        AttendanceClass::query()->lockForUpdate()->find($class->id); // two days added at once: one at a time
        $max = (int) config('attendance.sessions_per_semester');
        if ($class->sessions()->count() >= intdiv($max, max(1, (int) $class->periods_per_meeting))) {
            throw ValidationException::withMessages(['date' => ["This class already has its {$max} sessions for the semester. No more days can be added."]]);
        }
    }

    /** The class's times on that local date. @return array{starts_at: CarbonImmutable, ends_at: CarbonImmutable} */
    private function times(AttendanceClass $class, string $date): array
    {
        $at = fn (string $time) => CarbonImmutable::parse($date.' '.$time, (string) config('attendance.timezone'))->utc();

        return ['starts_at' => $at($class->start_time), 'ends_at' => $at($class->end_time)];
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
        $unpaid = UnpaidStudents::among($listed->all()); // never marked for them: neither P nor U

        $now = now();
        $rows = [];
        foreach ($listed->reject(fn ($id) => isset($unpaid[$id])) as $studentId) {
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
