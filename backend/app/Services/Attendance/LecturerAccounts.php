<?php

namespace App\Services\Attendance;

use App\Models\ActivityLog;
use App\Models\Attendance\AttendanceClass;
use App\Models\Exam\ExamRegistration;
use App\Models\Exam\ExamSection;
use App\Models\Exam\Lecturer;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\Students\StudentPhotos;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Lecturers' own accounts: they sign in with their lecturer ID, may change the first password, and
 * are locked out after 5 wrong passwords until the office gives a new one. The account is a normal user with the
 * Lecturer role and a made-up email that can never receive mail or be used on the staff sign-in form.
 *
 * A lecturer may instead be linked to a staff user (Attendance > Settings before this module). That account
 * keeps its own email sign-in and is never changed here.
 */
class LecturerAccounts
{
    private const EMAIL_DOMAIN = '@lecturer.invalid';

    private static ?string $defaultHash = null;

    public static function isLecturerAccount(?User $user): bool
    {
        return $user !== null && str_ends_with($user->email, self::EMAIL_DOMAIN);
    }

    /** Leaves lecturers out of a list of users: theirs are not staff accounts. */
    public static function exceptLecturers(Builder $users): Builder
    {
        return $users->where('email', 'not like', '%'.self::EMAIL_DOMAIN);
    }

    public static function role(): Role
    {
        $role = Role::query()->firstOrCreate(
            ['name' => 'Lecturer'],
            ['description' => 'Their own classes only: QR code, attendance, E-Grade and sheets.'],
        );
        if ($role->wasRecentlyCreated) {
            $role->permissions()->sync(Permission::whereIn('key', ['settings.view', 'attendance.view', 'attendance.update', 'attendance.export'])->pluck('id'));
        }

        return $role;
    }

    /** @return bool true when an account was made */
    public function create(Lecturer $lecturer): bool
    {
        if ($lecturer->user_id !== null || ! $lecturer->code) {
            return false;
        }

        DB::transaction(function () use ($lecturer) {
            $user = User::create([
                'name' => $lecturer->name_en ?: $lecturer->name_kh ?: $lecturer->code,
                'email' => 'lecturer-'.$lecturer->id.'-'.Str::lower(Str::random(6)).self::EMAIL_DOMAIN,
                'password' => self::defaultHash(),
                'is_active' => true,
                'must_change_password' => true, // still on the password of the office; only shown in the lecturer list
            ]);
            $user->roles()->sync([self::role()->id]);
            $lecturer->update(['user_id' => $user->id]);
        });

        return true;
    }

    /** Checks an ID and password. Counts wrong ones on the account, whatever phone or network they come from. */
    public function attempt(string $code, string $password): User
    {
        $lecturer = Lecturer::query()->whereRaw('lower(code) = ?', [mb_strtolower(trim($code))])->first();
        $user = $lecturer?->user_id ? User::query()->find($lecturer->user_id) : null;
        if (! $lecturer?->is_active || ! self::isLecturerAccount($user) || ! $user->is_active) {
            Hash::check($password, self::defaultHash()); // same time as a real check
            throw $this->refuse('Lecturer ID or password is incorrect.');
        }
        if ($user->locked_at) {
            throw $this->refuse('This account is locked after too many wrong passwords. Ask the Registrar\'s Office to reset it.');
        }

        if (! Hash::check($password, $user->password)) {
            User::query()->whereKey($user->id)->increment('failed_sign_ins');
            ActivityLog::record($user, 'Session', null, 'login_failed');
            if ($user->refresh()->failed_sign_ins >= (int) config('attendance.lecturer_max_failed_sign_ins')) {
                $user->forceFill(['locked_at' => now()])->save();
                throw $this->refuse('This account is now locked after too many wrong passwords. Ask the Registrar\'s Office to reset it.');
            }
            throw $this->refuse('Lecturer ID or password is incorrect.');
        }

        $user->forceFill(['failed_sign_ins' => 0, 'last_login_at' => now()])->save();

        return $user;
    }

    /**
     * Remove a lecturer the office added by mistake, with their own sign-in and photo. A lecturer who has
     * classes or exams is refused, so no history loses its name: they are turned off instead (Edit).
     * A staff account linked to the lecturer is never deleted.
     */
    public function delete(Lecturer $lecturer): void
    {
        // All campuses, not only the ones this admin sees: deleting would unassign every one of them.
        $classes = AttendanceClass::query()->where('lecturer_id', $lecturer->id)->count();
        abort_if($classes > 0, 422, "This lecturer still has {$classes} ".Str::plural('class', $classes).'. Delete the class or give it to another lecturer first.');
        // A deleted class is only hidden. Its attendance and scores keep the lecturer's name.
        $history = AttendanceClass::onlyTrashed()->where('lecturer_id', $lecturer->id)
            ->where(fn ($q) => $q->whereHas('sessions')->orWhereIn('id', DB::table('attendance_grades')->select('attendance_class_id')))->exists();
        abort_if($history, 422, 'A deleted class still holds this lecturer\'s attendance records. Turn off "Can sign in" instead (Edit).');
        $inExams = ExamSection::query()->where('lecturer_id', $lecturer->id)->exists()
            || ExamRegistration::query()->where('lecturer_id', $lecturer->id)->exists();
        abort_if($inExams, 422, 'This lecturer is used by an exam and cannot be deleted. Turn off "Can sign in" instead (Edit).');

        $photo = $lecturer->photo_path;
        DB::transaction(function () use ($lecturer) {
            $user = $lecturer->user_id ? User::query()->find($lecturer->user_id) : null;
            $lecturer->delete();
            if (self::isLecturerAccount($user)) {
                $this->endSessions($user);
                $user->tokens()->delete();
                $user->delete();
            }
        });
        if ($photo) {
            StudentPhotos::disk()->delete($photo); // only after the lecturer is really gone
        }
    }

    /** A new password from the office: unlocks the account, and ends its sessions. */
    public function reset(Lecturer $lecturer, ?string $password): void
    {
        if ($lecturer->user_id === null) {
            $this->create($lecturer);
            $lecturer->refresh();
        }
        $user = User::query()->find($lecturer->user_id);
        abort_unless(self::isLecturerAccount($user), 422, 'This lecturer signs in with a staff account. Change that password in Users.');

        $user->forceFill([
            'password' => $password ?: self::defaultHash(),
            'must_change_password' => true,
            'failed_sign_ins' => 0,
            'locked_at' => null,
            'remember_token' => Str::random(60),
        ])->save();
        $this->endSessions($user);
    }

    /** After the lecturer was edited: the account shows the new name, and a lecturer turned off is signed out. */
    public function followLecturer(Lecturer $lecturer): void
    {
        $user = $lecturer->user_id ? User::query()->find($lecturer->user_id) : null;
        if (! self::isLecturerAccount($user)) {
            return; // a staff account is managed in Users
        }
        $user->forceFill(['name' => $lecturer->name_en, 'is_active' => (bool) $lecturer->is_active, ...($lecturer->is_active ? [] : ['remember_token' => Str::random(60)])])->save();
        if (! $lecturer->is_active) {
            $this->endSessions($user);
        }
    }

    private function endSessions(User $user): void
    {
        if (config('session.driver') === 'database') {
            DB::table(config('session.table', 'sessions'))->where('user_id', $user->id)->delete();
        }
    }

    /** none / staff / locked / disabled / first_password / ready */
    public static function status(Lecturer $lecturer, ?User $user): string
    {
        return match (true) {
            $user === null => 'none',
            ! self::isLecturerAccount($user) => 'staff',
            $user->locked_at !== null => 'locked',
            ! $user->is_active || ! $lecturer->is_active => 'disabled',
            $user->must_change_password => 'first_password',
            default => 'ready',
        };
    }

    /** Hashed once per request: hashing it for every row would make a large import time out. */
    private static function defaultHash(): string
    {
        return self::$defaultHash ??= Hash::make((string) config('attendance.lecturer_default_password'));
    }

    private function refuse(string $message): ValidationException
    {
        return ValidationException::withMessages(['code' => [$message]]);
    }
}
