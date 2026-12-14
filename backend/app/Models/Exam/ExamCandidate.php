<?php

namespace App\Models\Exam;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A student as written in the exam import (not linked to the students table). */
class ExamCandidate extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    public function period(): BelongsTo
    {
        return $this->belongsTo(ExamPeriod::class, 'exam_period_id');
    }

    public function registrations(): HasMany
    {
        return $this->hasMany(ExamRegistration::class);
    }
}
