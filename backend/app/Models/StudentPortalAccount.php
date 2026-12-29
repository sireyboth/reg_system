<?php

namespace App\Models;

use App\Support\StudentCode;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Laravel\Sanctum\HasApiTokens;

/**
 * The sign-in of one student ID: its password (empty = still the default), lock and Digital Docs tokens.
 * The rules are in App\Services\Students\StudentSignIn.
 *
 * Signed in = a Sanctum token sent as "Authorization: Bearer …" (EnsureStudentPortalToken). Kept apart
 * from staff sign-in on purpose: a student's token never opens a staff route, and the other way round.
 */
class StudentPortalAccount extends Model
{
    use HasApiTokens;

    protected $fillable = ['student_code', 'last_login_at'];

    protected $hidden = ['password'];

    protected function casts(): array
    {
        return ['last_login_at' => 'datetime', 'locked_at' => 'datetime', 'failed_sign_ins' => 'integer'];
    }

    /** IDs are matched without case, surrounding spaces or a missing 00, like the ID card portal. */
    public static function normalizeCode(string $code): string
    {
        return mb_strtolower((string) StudentCode::normalize($code));
    }

    /**
     * Every registration of this student ID (ID + Major + Batch), newest first. Deleted registrations
     * are left out: a student removed from the list cannot send requests for it.
     */
    public function registrations()
    {
        return Student::query()
            ->whereRaw('lower(student_code) = ?', [$this->student_code])
            ->orderByDesc('id');
    }

    public function requests(): HasMany
    {
        return $this->hasMany(StudentRequest::class, 'portal_account_id');
    }
}
