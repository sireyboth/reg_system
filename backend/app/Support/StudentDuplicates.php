<?php

namespace App\Support;

use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Student;

/**
 * Registration rule: the same Student ID + Status + Major cannot be registered twice.
 * The same ID with another major (or another status) is allowed: one person can study two majors.
 */
class StudentDuplicates
{
    /** The existing registration that clashes, or null. Includes deleted records (they still hold the slot). */
    public static function find(string $studentCode, ?string $status, int $majorId, ?int $ignoreId = null): ?Student
    {
        return Student::withTrashed()
            ->where('student_code', $studentCode)
            ->where('major_id', $majorId)
            ->when($status === null || $status === '',
                fn ($q) => $q->whereNull('status'),
                fn ($q) => $q->where('status', $status))
            ->when($ignoreId, fn ($q) => $q->whereKeyNot($ignoreId))
            ->first();
    }

    public static function message(Student $existing): string
    {
        $status = $existing->status
            ? LookupOption::where('type', 'student_status')->where('code', $existing->status)->value('name_en') ?? $existing->status
            : 'blank';
        $major = Major::whereKey($existing->major_id)->value('name_en');
        $deleted = $existing->trashed() ? ' (the record is deleted; restore it instead)' : '';

        return "Student ID {$existing->student_code} is already registered with status \"{$status}\" in major \"{$major}\": "
            ."{$existing->name_en}{$deleted}. The same ID, status and major cannot be added twice.";
    }
}
