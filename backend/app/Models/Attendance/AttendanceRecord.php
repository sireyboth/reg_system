<?php

namespace App\Models\Attendance;

use App\Models\Concerns\RecordsActivity;
use App\Models\Student;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One student's mark in one session: present / late (from the scan), absent, excused. */
class AttendanceRecord extends Model
{
    // Scans and every change by a lecturer are kept in the student's activity history.
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['scanned_at' => 'datetime', 'distance_m' => 'integer', 'new_browser' => 'boolean'];
    }

    protected function activitySubject(): Model
    {
        // withTrashed: a student removed from the list later still owns their history.
        return $this->student()->withTrashed()->firstOrFail();
    }

    public function session(): BelongsTo
    {
        return $this->belongsTo(AttendanceSession::class, 'attendance_session_id');
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class)->withoutGlobalScope(Student::CLASS_ONLY_SCOPE);
    }

    public function changedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
