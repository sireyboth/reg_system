<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceSession;
use Carbon\CarbonImmutable;

/**
 * The changing QR code of an open session. Time is cut into steps of `qr_seconds`; the token of a step
 * is an HMAC of the step number and the running session of the day (1 or 2) with the session's secret, so only
 * the server can make or check one. A photo of the code stops working once its step and the grace steps have
 * passed, and at once when the lecturer goes on to the other session: that one needs a new scan.
 */
class AttendanceQr
{
    public function __construct(private SessionClock $clock) {}

    public function step(?CarbonImmutable $at = null): int
    {
        return intdiv(($at ?? CarbonImmutable::now())->getTimestamp(), $this->seconds());
    }

    public function token(AttendanceSession $session, ?int $step = null): string
    {
        return substr(hash_hmac('sha256', ($step ?? $this->step()).'|'.$this->clock->period($session), $session->secret), 0, 16);
    }

    public function isValid(AttendanceSession $session, string $token): bool
    {
        $now = $this->step();
        foreach (range(0, max(0, (int) config('attendance.qr_grace_steps', 1))) as $back) {
            if (hash_equals($this->token($session, $now - $back), $token)) {
                return true;
            }
        }

        return false;
    }

    /** What the lecturer's screen shows: the link to put in the QR code and when it changes. */
    public function current(AttendanceSession $session): array
    {
        $step = $this->step();

        return [
            'url' => rtrim((string) config('attendance.scan_url'), '/').'/'.$session->code.'?t='.$this->token($session, $step),
            'expires_at' => CarbonImmutable::createFromTimestamp(($step + 1) * $this->seconds())->toIso8601String(),
            'seconds' => $this->seconds(),
        ];
    }

    private function seconds(): int
    {
        return max(5, (int) config('attendance.qr_seconds', 30));
    }
}
