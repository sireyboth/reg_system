<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceSession;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/**
 * Which session (period) of the class day is running, and since when. The day starts when the lecturer first
 * shows the QR code, with session 1. Only the lecturer starts session 2 (choose): it never starts by itself, so a
 * student cannot scan a second time before the lecturer wants it. Late counts from the moment its QR code is shown.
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
     * The lecturer picks the session. Another session in which nobody has a mark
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
        return min($this->periods($session), $session->chosen_period ?: 1);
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
}
