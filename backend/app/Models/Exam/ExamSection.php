<?php

namespace App\Models\Exam;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One subject + lecturer in one room at one day and time slot. One roster row. */
class ExamSection extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['attendance_saved_at' => 'datetime', 'scores_saved_at' => 'datetime'];
    }

    public function day(): BelongsTo
    {
        return $this->belongsTo(ExamDay::class, 'exam_day_id');
    }

    public function timeSlot(): BelongsTo
    {
        return $this->belongsTo(ExamTimeSlot::class, 'exam_time_slot_id');
    }

    public function room(): BelongsTo
    {
        return $this->belongsTo(ExamRoom::class, 'exam_room_id');
    }

    public function subject(): BelongsTo
    {
        return $this->belongsTo(ExamSubject::class, 'exam_subject_id');
    }

    public function lecturer(): BelongsTo
    {
        return $this->belongsTo(Lecturer::class);
    }

    public function assignments(): HasMany
    {
        return $this->hasMany(ExamAssignment::class);
    }
}
