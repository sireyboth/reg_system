<?php

namespace App\Services\Students;

use App\Models\Student;
use App\Models\StudentPortalAccount;
use Illuminate\Support\Facades\Hash;

/**
 * The one password of a student ID, for the academic calendar, attendance check-in and Digital Docs.
 * It starts as config students.student_default_password, the student may change it, and after
 * config students.student_max_failed_sign_ins wrong tries it is locked until the office opens it.
 * (The ID photo page keeps its own shared password, students.portal_password.)
 */
class StudentSignIn
{
    public const OK = 'ok';

    public const WRONG = 'wrong';

    public const LOCKED = 'locked';

    /** @return array{0: string, 1: ?StudentPortalAccount} one of the results above, and the account when OK */
    public function attempt(string $studentCode, string $password): array
    {
        $code = StudentPortalAccount::normalizeCode($studentCode);
        if (! Student::query()->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)->whereRaw('lower(student_code) = ?', [$code])->exists()) {
            return [self::WRONG, null];
        }
        $account = StudentPortalAccount::firstOrCreate(['student_code' => $code]);
        if ($account->locked_at) {
            return [self::LOCKED, null];
        }
        if (! $this->matches($account, $password)) {
            // Counted in the database, so tries sent at the same moment are all counted.
            $account->newQuery()->whereKey($account->id)->increment('failed_sign_ins');
            if ($account->refresh()->failed_sign_ins >= (int) config('students.student_max_failed_sign_ins')) {
                $account->forceFill(['locked_at' => now()])->save();

                return [self::LOCKED, null];
            }

            return [self::WRONG, null];
        }
        if ($account->failed_sign_ins) {
            $account->forceFill(['failed_sign_ins' => 0])->save();
        }

        return [self::OK, $account];
    }

    public function change(StudentPortalAccount $account, string $password): void
    {
        $account->forceFill(['password' => Hash::make($password)])->save();
        $account->tokens()->delete(); // sign in again everywhere with the new one
    }

    /** By the office: open the lock, and optionally go back to the default password. */
    public function unlock(StudentPortalAccount $account, bool $resetPassword): void
    {
        $account->forceFill(['failed_sign_ins' => 0, 'locked_at' => null, ...($resetPassword ? ['password' => null] : [])])->save();
        if ($resetPassword) {
            $account->tokens()->delete();
        }
    }

    private function matches(StudentPortalAccount $account, string $password): bool
    {
        return $account->password
            ? Hash::check($password, $account->password)
            : hash_equals((string) config('students.student_default_password'), $password);
    }
}
