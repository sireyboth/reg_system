<?php

namespace App\Services\Students;

use App\Models\StudentPortalAccount;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Support\Facades\Crypt;

/**
 * Keeps a student's phone signed in to the academic calendar (/my-calendar and the dates on /home), so the
 * password is typed once. The key opens only the batch's dates: no name, scores or other personal data.
 * Encrypted, not stored: it stops working after DAYS, or as soon as the password is changed or reset.
 */
class CalendarKey
{
    private const DAYS = 180;

    public function make(StudentPortalAccount $account): string
    {
        return Crypt::encrypt(['calendar' => $account->id, 'password' => $this->mark($account), 'until' => now()->addDays(self::DAYS)->timestamp]);
    }

    /** The account a key belongs to, or null when the student has to sign in again. */
    public function account(?string $key): ?StudentPortalAccount
    {
        try {
            $data = $key ? Crypt::decrypt($key) : null;
        } catch (DecryptException) {
            return null; // not a key of ours, or changed on the way
        }
        if (! is_array($data) || ! isset($data['calendar'], $data['password'], $data['until']) || $data['until'] < now()->timestamp) {
            return null;
        }
        $account = StudentPortalAccount::find($data['calendar']);

        return $account && hash_equals($this->mark($account), $data['password']) ? $account : null;
    }

    /** Changes with the password, without carrying the password's own hash. */
    private function mark(StudentPortalAccount $account): string
    {
        return hash('sha256', $account->id.'|'.$account->password);
    }
}
