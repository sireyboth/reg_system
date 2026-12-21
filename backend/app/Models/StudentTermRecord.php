<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One semester of a student's studies (Y1S1, Y1S2, ...): replaces the Y1S1...Y5S2 Excel columns.
 * is_paid is the "paid" tick copied by hand from the WU system (used for paid_through). It is NOT the
 * Unpaid / Paid classification of the monthly report, which only looks at `status`.
 * Moving to a new semester adds a row; existing rows are history and stay as they were.
 */
class StudentTermRecord extends Model
{
    use BelongsToStudent;

    protected $fillable = ['academic_year_id', 'year_level', 'semester', 'class_group_id', 'status', 'is_paid', 'registered_at', 'note', 'created_by'];

    protected function casts(): array
    {
        return ['year_level' => 'integer', 'semester' => 'integer', 'is_paid' => 'boolean', 'registered_at' => 'datetime'];
    }

    protected static function booted(): void
    {
        // Keep the student's "current placement" columns equal to the latest term record.
        static::saved(fn (StudentTermRecord $record) => $record->student->syncCurrentPlacement());
        static::deleted(fn (StudentTermRecord $record) => $record->student->syncCurrentPlacement());
    }

    public function academicYear(): BelongsTo
    {
        return $this->belongsTo(AcademicYear::class);
    }

    public function classGroup(): BelongsTo
    {
        return $this->belongsTo(ClassGroup::class);
    }

    /** "Y1S2" */
    public function label(): string
    {
        return "Y{$this->year_level}S{$this->semester}";
    }
}
