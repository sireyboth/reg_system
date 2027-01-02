<?php

namespace App\Models\Attendance;

use App\Models\Batch;
use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One date of the academic calendar of one batch. */
class AcademicEvent extends Model
{
    use RecordsActivity;

    public const KINDS = ['term', 'makeup', 'admission_notice', 'admission', 'exam', 'result', 'appeal', 'scholarship', 'staff', 'other'];

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'batch_id' => 'integer',
            'year_level' => 'integer',
            'semester' => 'integer',
            'intake' => 'integer',
            'sitting' => 'integer',
            'date' => 'date:Y-m-d',
        ];
    }

    /**
     * All a student sees, as the registrar asked: class and make-up start and end, the result announcement,
     * and admission and result of supplementary exam 1 and 2 (sitting). Every other date is for staff.
     * The page works out "next semester starts" from the class dates. Keep events.ts studentsSee() the same.
     */
    public function scopeShownToStudents(Builder $query): Builder
    {
        return $query->where(fn (Builder $q) => $q
            ->where(fn (Builder $q) => $q->whereIn('kind', ['term', 'makeup'])->whereIn('phase', ['start', 'end']))
            ->orWhere('kind', 'result')
            ->orWhere(fn (Builder $q) => $q->where('kind', 'admission')->where('sitting', '>', 0)));
    }

    /**
     * The dates of one student: their own year and semester, and the day classes start in the semester after it.
     * Students of one batch can be in different semesters, so the batch alone is not enough (registrar, 2026-12-29).
     */
    public function scopeForSemester(Builder $query, int $year, int $semester): Builder
    {
        [$nextYear, $nextSemester] = $semester === 1 ? [$year, 2] : [$year + 1, 1];

        return $query->where(fn (Builder $q) => $q
            ->where(fn (Builder $q) => $q->where('year_level', $year)->where('semester', $semester))
            ->orWhere(fn (Builder $q) => $q->where('year_level', $nextYear)->where('semester', $nextSemester)->where('kind', 'term')->where('phase', 'start')));
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    /** What the calendar pages show. */
    public function toRow(): array
    {
        return [
            ...$this->only(['id', 'batch_id', 'year_level', 'semester', 'study', 'intake', 'kind', 'phase', 'sitting', 'title']),
            'date' => $this->date->format('Y-m-d'),
        ];
    }
}
