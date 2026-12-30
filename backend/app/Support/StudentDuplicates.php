<?php

namespace App\Support;

use App\Models\Batch;
use App\Models\Major;
use App\Models\Student;

/**
 * Registration rule (the registrar's, confirmed 2026-12-16): one registration per Student ID + Major + Batch.
 *
 * - Another major is always allowed: one person can study two majors.
 * - Another batch is allowed: a student who left an old batch and came back in a new one (e.g. B21 Dropout,
 *   then B22 Re-enrolled) gets a new registration; the old one stays as history.
 * - Same ID + Major + Batch is one registration: its semesters join one history, and the same semester
 *   cannot be registered twice.
 * - The Status column (New / Old) is information only; it does not decide duplicates.
 */
class StudentDuplicates
{
    /** The existing registration that clashes, or null. Includes deleted records (they still hold the slot). */
    public static function find(string $studentCode, int $majorId, int $batchId, ?int $ignoreId = null): ?Student
    {
        // Ignores the campus filter: the database rule is global, so a clash at another campus still counts.
        return Student::withTrashed()->withoutGlobalScopes()
            ->where('student_code', $studentCode)
            ->where('major_id', $majorId)
            ->where('batch_id', $batchId)
            ->where('class_only', false)
            ->when($ignoreId, fn ($q) => $q->whereKeyNot($ignoreId))
            ->first();
    }

    public static function message(Student $existing): string
    {
        $major = Major::whereKey($existing->major_id)->value('name_en');
        $batch = Batch::whereKey($existing->batch_id)->value('code') ?? Batch::whereKey($existing->batch_id)->value('name_en');
        $deleted = $existing->trashed() ? ' (the record is deleted; restore it instead)' : '';

        // Do not reveal the name of a student from a campus the user cannot access.
        $who = (request()->user()?->canAccessCampus($existing->campus_id) ?? true) ? $existing->name_en : 'another campus';

        return "Student ID {$existing->student_code} is already registered in major \"{$major}\", batch {$batch}: "
            ."{$who}{$deleted}. The same ID, major and batch is one registration: add the semester to that record instead.";
    }
}
