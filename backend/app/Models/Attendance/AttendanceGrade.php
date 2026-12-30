<?php

namespace App\Models\Attendance;

use App\Models\Concerns\RecordsActivity;
use App\Models\Student;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** The scores a lecturer typed for one student in one class (E-Grade). Totals and grades are worked out by EGrade. */
class AttendanceGrade extends Model
{
    // Every score change is kept in the student's activity history.
    use RecordsActivity;

    public const SCORES = ['attendance', 'homework_1', 'homework_2', 'homework_3', 'assignment', 'midterm', 'final'];

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return array_fill_keys(self::SCORES, 'float');
    }

    protected function activitySubject(): Model
    {
        return $this->student()->withTrashed()->firstOrFail();
    }

    protected function activityContext(): array
    {
        return ['subject' => $this->attendanceClass?->subject];
    }

    public function attendanceClass(): BelongsTo
    {
        return $this->belongsTo(AttendanceClass::class);
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class)->withoutGlobalScope(Student::CLASS_ONLY_SCOPE);
    }
}
