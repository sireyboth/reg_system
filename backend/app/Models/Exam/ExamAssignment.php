<?php

namespace App\Models\Exam;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A student in a seat. Attendance: present (default), reject, delay. */
class ExamAssignment extends Model
{
    public const ATTENDANCE = ['present', 'reject', 'delay'];

    /** Attendance values that hand in an exam paper (counted on the roster). */
    public const SHEET_ATTENDANCE = ['present', 'delay'];

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['added_after_lock' => 'boolean', 'seat_no' => 'integer'];
    }

    public function registration(): BelongsTo
    {
        return $this->belongsTo(ExamRegistration::class, 'exam_registration_id');
    }

    public function section(): BelongsTo
    {
        return $this->belongsTo(ExamSection::class, 'exam_section_id');
    }

    public function candidate(): BelongsTo
    {
        return $this->belongsTo(ExamCandidate::class, 'exam_candidate_id');
    }
}
