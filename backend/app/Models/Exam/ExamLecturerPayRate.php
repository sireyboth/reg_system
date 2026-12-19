<?php

namespace App\Models\Exam;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A subject + lecturer's own price per paper (and note) in one exam period; overrides the period's price. */
class ExamLecturerPayRate extends Model
{
    // Prices are money: every change is kept in the exam period's change log.
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['price' => 'float'];
    }

    public function period(): BelongsTo
    {
        return $this->belongsTo(ExamPeriod::class, 'exam_period_id');
    }

    protected function activitySubject(): Model
    {
        return $this->period;
    }
}
