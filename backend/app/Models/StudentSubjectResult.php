<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One attempt at a subject. A retake is a new row with the next attempt_no; the old attempts stay as
 * history and only the latest one counts. letter / grade_point are always set by GradingService.
 * Changes are logged against the student (Change log tab).
 */
class StudentSubjectResult extends Model
{
    use BelongsToStudent;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'attempt_no' => 'integer',
            'score' => 'float',
            'grade_point' => 'float',
            'credits' => 'float',
        ];
    }

    /** The log shows which subject and attempt a score line belongs to. */
    protected function activityContext(): array
    {
        $subject = $this->subject;

        return ['subject' => $subject ? "{$subject->code} {$subject->name_en}" : "#{$this->subject_id}", 'attempt' => $this->attempt_no];
    }

    public function subject(): BelongsTo
    {
        return $this->belongsTo(CurriculumSubject::class, 'subject_id');
    }
}
