<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Laravel\Sanctum\HasApiTokens;

/**
 * A student ID that has signed in to the Digital Docs portal. Every student signs in with their
 * student ID and the shared default password (config students.docs_default_password); this row only
 * holds their sign-in tokens.
 *
 * Signed in = a Sanctum token sent as "Authorization: Bearer …" (EnsureStudentPortalToken). Kept apart
 * from staff sign-in on purpose: a student's token never opens a staff route, and the other way round.
 */
class StudentPortalAccount extends Model
{
    use HasApiTokens;

    protected $fillable = ['student_code', 'last_login_at'];

    protected function casts(): array
    {
        return ['last_login_at' => 'datetime'];
    }

    /** IDs are matched without case or surrounding spaces, like the ID card portal. */
    public static function normalizeCode(string $code): string
    {
        return mb_strtolower(trim($code));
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
