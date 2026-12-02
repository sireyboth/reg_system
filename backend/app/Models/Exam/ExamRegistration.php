<?php

namespace App\Models\Exam;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasOne;

/** One student taking one subject in an exam period. Paid / No is recorded here. */
class ExamRegistration extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['is_paid' => 'boolean', 'paid_marked_at' => 'datetime'];
    }

    public function candidate(): BelongsTo
    {
        return $this->belongsTo(ExamCandidate::class, 'exam_candidate_id');
    }

    public function subject(): BelongsTo
    {
        return $this->belongsTo(ExamSubject::class, 'exam_subject_id');
    }

    public function lecturer(): BelongsTo
    {
        return $this->belongsTo(Lecturer::class);
    }

    public function assignment(): HasOne
    {
        return $this->hasOne(ExamAssignment::class);
    }
}
