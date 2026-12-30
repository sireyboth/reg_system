<?php

namespace App\Services\IdCards;

use App\Models\ActivityLog;
use App\Models\Student;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * Limits how often one student ID may sign in to the ID card portal (students.portal_sign_in_limit, 3 by
 * default), so a shared or guessed ID cannot be used again and again. An admin allows more on the ID
 * cards screen (reset).
 *
 * Each sign-in with the ID and password counts and returns a session key. The browser keeps the key and
 * sends it with every later request, so refreshing the page or moving from /login to /id-photo continues
 * the session without counting. Only the newest session is valid: signing in again (e.g. on another
 * phone) ends the previous one. The key is stored hashed, like a password.
 *
 * Counted on every registration of the student ID, like the photo.
 */
class PortalSignIns
{
    public static function limit(): int
    {
        return max(1, (int) config('students.portal_sign_in_limit'));
    }

    public static function used(Student $student): int
    {
        return (int) $student->portal_sign_ins;
    }

    public static function limitReached(Student $student): bool
    {
        return self::used($student) >= self::limit();
    }

    /** Counts a sign-in and returns the new session key. Call only when limitReached() is false. */
    public static function start(Student $student): string
    {
        $key = Str::random(40);
        self::rows($student)->update([
            'portal_sign_ins' => self::used($student) + 1,
            'portal_session_hash' => hash('sha256', $key),
        ]);
        $student->refresh();

        return $key;
    }

    /** Whether `key` is the student's current session key. */
    public static function isCurrent(Student $student, ?string $key): bool
    {
        return $key !== null && $key !== '' && $student->portal_session_hash !== null
            && hash_equals($student->portal_session_hash, hash('sha256', $key));
    }

    /** Admin: lets the student sign in `limit()` more times. The current session, if any, stays valid. */
    public static function reset(Student $student): void
    {
        self::rows($student)->update(['portal_sign_ins' => 0]);
    }

    /**
     * reset() for many students at once. Only the blocked ones among `ids` change. A fixed number of
     * queries for up to 500 students, with one log line each. Returns how many were allowed again.
     */
    public static function resetBlocked(array $ids): int
    {
        return DB::transaction(function () use ($ids) {
            $students = Student::query()->whereIn('id', $ids)->where('portal_sign_ins', '>=', self::limit())
                ->lockForUpdate()->get(['id', 'student_code', 'portal_sign_ins']);
            Student::withTrashed()->whereIn('student_code', $students->pluck('student_code'))->update(['portal_sign_ins' => 0]);

            $shared = [
                'subject_type' => (new Student)->getMorphClass(), 'record_type' => 'StudentPortalSignIn', 'event' => 'updated',
                'causer_id' => auth()->id(), 'ip_address' => request()->ip(), 'created_at' => now(),
            ];
            ActivityLog::insert($students->map(fn (Student $s) => [
                ...$shared,
                'subject_id' => $s->id,
                'record_id' => $s->id,
                'properties' => json_encode(['old' => ['sign_ins' => self::used($s)], 'new' => ['sign_ins' => 0]]),
            ])->all());

            return $students->count();
        });
    }

    private static function rows(Student $student)
    {
        return Student::withTrashed()->where('student_code', $student->student_code);
    }
}
