<?php

namespace App\Models\Concerns;

use App\Models\Student;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** For records that belong to a student: their activity is logged against that student. */
trait BelongsToStudent
{
    use RecordsActivity;

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class)->withTrashed();
    }

    protected function activitySubject(): Model
    {
        return $this->student;
    }
}
