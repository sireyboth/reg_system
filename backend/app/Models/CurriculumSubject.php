<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A subject of a major's curriculum, placed in one semester (Y1S1 ... Y4S2). */
class CurriculumSubject extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'semester_no' => 'integer',
            'display_order' => 'integer',
            'credits' => 'float',
            'is_special' => 'boolean',
            'is_active' => 'boolean',
        ];
    }

    public function major(): BelongsTo
    {
        return $this->belongsTo(Major::class);
    }

    public function degreeType(): BelongsTo
    {
        return $this->belongsTo(DegreeType::class);
    }

    public function fromBatch(): BelongsTo
    {
        return $this->belongsTo(Batch::class, 'from_batch_id');
    }

    public function toBatch(): BelongsTo
    {
        return $this->belongsTo(Batch::class, 'to_batch_id');
    }

    /** Lists always follow display_order (id only breaks ties), never the code. */
    public function scopeOrdered(Builder $query): Builder
    {
        return $query->orderBy('semester_no')->orderBy('display_order')->orderBy('id');
    }

    /** "Y2S1" -> 3. Returns null when the text is not Y1S1..Y4S2. */
    public static function semesterNo(string $label): ?int
    {
        if (! preg_match('/^Y([1-4])S([12])$/', strtoupper(trim($label)), $m)) {
            return null;
        }

        return ((int) $m[1] - 1) * 2 + (int) $m[2];
    }

    /** 3 -> "Y2S1" */
    public static function semesterLabel(int $semesterNo): string
    {
        return 'Y'.intdiv($semesterNo - 1, 2) + 1 .'S'.(($semesterNo - 1) % 2 + 1);
    }

    /**
     * Subjects a student follows: their major and degree type, active, and whose batch range
     * (from_batch..to_batch, compared by the batch start year) contains the student's batch.
     * A bound whose batch has no start year is ignored.
     */
    public function scopeForStudent(Builder $query, Student $student): Builder
    {
        $year = $student->batch?->start_year ?? Batch::whereKey($student->batch_id)->value('start_year');

        return $query->forCurriculum($student->major_id, $student->degree_type_id, $year);
    }

    /** The same rule from plain values: used by the Certificates page, which has typed names instead of a student. */
    public function scopeForCurriculum(Builder $query, ?int $majorId, ?int $degreeTypeId, ?int $batchYear): Builder
    {
        return $query->where('major_id', $majorId)
            ->where('degree_type_id', $degreeTypeId)
            ->where('is_active', true)
            ->when($batchYear, fn (Builder $q) => $q
                ->where(fn ($q) => $q->whereNull('from_batch_id')->orWhereHas('fromBatch', fn ($b) => $b->whereNull('start_year')->orWhere('start_year', '<=', $batchYear)))
                ->where(fn ($q) => $q->whereNull('to_batch_id')->orWhereHas('toBatch', fn ($b) => $b->whereNull('start_year')->orWhere('start_year', '>=', $batchYear))));
    }
}
