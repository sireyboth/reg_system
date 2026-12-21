<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * The student contract (កិច្ចសន្យានិស្សិត) staff make in Digital Docs > Contract and print for the student
 * to sign. Changes are written to the student's Change log (BelongsToStudent).
 *
 * Rule (registrar, 2026-12-20): one contract per student ID, across all their registrations. A second one
 * is a "special case": staff must write why (is_special + special_reason).
 */
class StudentContract extends Model
{
    use BelongsToStudent;

    /** Score record: a scan, photo or the portal's PDF. Optional. */
    public const ATTACHMENT_RULES = ['nullable', 'file', 'mimes:pdf,jpg,jpeg,png', 'mimetypes:application/pdf,image/jpeg,image/png', 'max:5120'];

    protected $fillable = [
        'student_id', 'academic_year_id', 'year_level', 'semester', 'phone', 'contract_date',
        'acknowledgement', 'promise', 'snapshot', 'attachment_path', 'attachment_name', 'attachment_mime',
        'attachment_size', 'is_special', 'special_reason', 'created_by',
    ];

    protected function casts(): array
    {
        return [
            'contract_date' => 'date',
            'snapshot' => 'array',
            'is_special' => 'boolean',
            'year_level' => 'integer',
            'semester' => 'integer',
            'attachment_size' => 'integer',
        ];
    }

    public function academicYear(): BelongsTo
    {
        return $this->belongsTo(AcademicYear::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** Contracts of this student ID, in any of their registrations (same ID in another major or batch). */
    public function scopeForStudentCode(Builder $query, string $code): Builder
    {
        return $query->whereHas('student', fn ($q) => $q->withTrashed()->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($code))]));
    }

    /** "CT-2026-00012": readable number, made from the row id once it exists. */
    public function assignReference(): void
    {
        $this->reference = sprintf('CT-%s-%05d', $this->created_at?->format('Y') ?? now()->format('Y'), $this->id);
        $this->saveQuietly();
    }
}
