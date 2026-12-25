<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceSession;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Which session (period) of the class day is running, and since when. The day starts when the lecturer first
 * shows the QR code. Session 2 can start one session length later (90 minutes of a 3-hour class) and starts at
 * the moment its QR code is really shown, so a long break does not make everyone late. The lecturer may also
 * pick the session at any time (choose); from then on the clock no longer changes it.
 */
class SessionClock
{
    /** The running period, with its start saved the first time it is reached. */
    public function tick(AttendanceSession $session): int
    {
        if (! isset($session->period_starts[$this->period($session)])) {
            DB::transaction(function () use ($session) {
                $this->reloadLocked($session);
                $this->start($session, $this->period($session)); // read again: the lecturer may just have changed it
            });
        }

        return $this->period($session);
    }

    /**
     * The lecturer picks the session, without waiting for the clock. Another session in which nobody has a mark
     * counts as not held, so a wrong tap (or starting with session 2) does not make the whole class absent there.
     */
    public function choose(AttendanceSession $session, int $period): void
    {
        DB::transaction(function () use ($session, $period) {
            $this->reloadLocked($session);
            $marked = $session->records()->distinct()->pluck('period')->map(fn ($p) => (int) $p)->all();
            $session->chosen_period = $period;
            $session->period_starts = array_filter((array) $session->period_starts,
                fn ($start, $p) => (int) $p === $period || in_array((int) $p, $marked, true), ARRAY_FILTER_USE_BOTH);
            $this->start($session, $period);
        });
    }

    public function period(AttendanceSession $session): int
    {
        if ($session->chosen_period) {
            return min($this->periods($session), $session->chosen_period);
        }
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

    /** When the clock starts the next period; null in the last one, or once the lecturer picks the session. */
    public function nextAt(AttendanceSession $session): ?CarbonImmutable
    {
        if ($session->chosen_period) {
            return null;
        }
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

    /** Saves the start of a period; one that already started keeps its time, so Late does not begin again. */
    private function start(AttendanceSession $session, int $period): void
    {
        $starts = (array) $session->period_starts;
        $starts[$period] ??= CarbonImmutable::now()->toIso8601String();
        $session->period_starts = $starts;
        $session->save();
    }

    private function reloadLocked(AttendanceSession $session): void
    {
        $session->setRawAttributes(AttendanceSession::query()->lockForUpdate()->findOrFail($session->id)->getAttributes(), true);
    }

    /** Length of one period: the class time divided by its periods. */
    private function minutes(AttendanceSession $session): int
    {
        return max(1, intdiv((int) abs($session->starts_at->diffInMinutes($session->ends_at)), $this->periods($session)));
    }
}
