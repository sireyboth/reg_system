<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceSession;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Which session (period) of the class day is running, and since when. The day starts when the lecturer first
 * shows the QR code. Session 2 can start one session length later (90 minutes of a 3-hour class) and starts at
 * the moment its QR code is really shown, so a long break does not make everyone late.
 */
class SessionClock
{
    /** The running period, with its start saved the first time it is reached. */
    public function tick(AttendanceSession $session): int
    {
        $period = $this->period($session);
        if (! isset($session->period_starts[$period])) {
            DB::transaction(function () use ($session, $period) {
                $locked = AttendanceSession::query()->lockForUpdate()->findOrFail($session->id);
                $starts = (array) $locked->period_starts;
                $starts[$period] ??= CarbonImmutable::now()->toIso8601String();
                $locked->update(['period_starts' => $starts]);
                $session->setRawAttributes($locked->getAttributes(), true);
            });
        }

        return $period;
    }

    public function period(AttendanceSession $session): int
    {
        $first = $this->startOf($session, 1);
        if (! $first) {
            return 1;
        }
        $elapsed = max(0, $first->diffInSeconds(CarbonImmutable::now(), false));

        return min($this->periods($session), intdiv((int) $elapsed, $this->minutes($session) * 60) + 1);
    }

    public function startOf(AttendanceSession $session, int $period): ?CarbonImmutable
    {
        $at = $session->period_starts[$period] ?? null;

        return $at ? CarbonImmutable::parse($at) : null;
    }

    /** From this moment on, a scan in the period is Late. */
    public function lateAt(AttendanceSession $session, int $period): ?CarbonImmutable
    {
        return $this->startOf($session, $period)?->addMinutes($session->attendanceClass->late_after_minutes);
    }

    /** When the next period can start; null in the last one. */
    public function nextAt(AttendanceSession $session): ?CarbonImmutable
    {
        $period = $this->period($session);

        return $period < $this->periods($session) ? $this->startOf($session, 1)?->addMinutes($period * $this->minutes($session)) : null;
    }

    /** Periods whose QR code was shown: only these get U for a student who did not scan. @return list<int> */
    public function started(AttendanceSession $session): array
    {
        return array_map('intval', array_keys((array) $session->period_starts));
    }

    public function periods(AttendanceSession $session): int
    {
        return max(1, (int) $session->attendanceClass->periods_per_meeting);
    }

    /** Length of one period: the class time divided by its periods. */
    private function minutes(AttendanceSession $session): int
    {
        return max(1, intdiv((int) abs($session->starts_at->diffInMinutes($session->ends_at)), $this->periods($session)));
    }
}
