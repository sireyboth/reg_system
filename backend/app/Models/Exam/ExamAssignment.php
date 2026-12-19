<?php

namespace App\Models\Exam;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A student in a seat. Attendance: present (default), reject, delay. */
class ExamAssignment extends Model
{
    public const ATTENDANCE = ['present', 'reject', 'delay'];

    /** Attendance values that hand in an exam paper (counted on the roster). */
    public const SHEET_ATTENDANCE = ['present', 'delay'];

    /** Attendance that means the student was absent: no paper, so no score may be entered. */
    public const ABSENT = 'reject';

    /** Highest score: every exam paper is marked out of 100. */
    public const MAX_SCORE = 100;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['added_after_lock' => 'boolean', 'seat_no' => 'integer', 'score' => 'float'];
    }

    /** Seats whose subject is paid. Only paid students may get a score. */
    public function scopePaid(Builder $query): void
    {
        $query->whereHas('registration', fn ($q) => $q->where('is_paid', true));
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
