<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Database\Factories\StudentFactory;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\Relations\MorphMany;
use Illuminate\Database\Eloquent\SoftDeletes;
use App\Models\Scopes\CampusScope;
use Illuminate\Database\Eloquent\Attributes\ScopedBy;

#[ScopedBy([CampusScope::class])]
class Student extends Model
{
    /** @use HasFactory<StudentFactory> */
    use HasFactory, RecordsActivity, SoftDeletes;

    /** The parent's Telegram: a phone number or a @username, which is what a t.me link can open. */
    public const TELEGRAM_RULE = 'regex:/^(@?[A-Za-z][A-Za-z0-9_]{3,31}|\+?[0-9][0-9 ]{7,19})$/';

    /**
     * Global scope that hides class-only records everywhere: the main list, reports, ID cards, exams, letters.
     * Attendance lifts it, because a class list may hold them.
     */
    public const CLASS_ONLY_SCOPE = 'classOnly';

    protected static function booted(): void
    {
        static::addGlobalScope(self::CLASS_ONLY_SCOPE, fn (Builder $query) => $query->where($query->getModel()->qualifyColumn('class_only'), false));
    }

    /** Fields the form writes directly. Placement and audit columns are set by the system. */
    public const FORM_FIELDS = [
        'student_code', 'batch_id', 'name_kh', 'name_en', 'surname', 'given_name', 'gender', 'date_of_birth',
        'degree_type_id', 'shift_id', 'major_id', 'campus_id', 'intake_id', 'status', 'registered_at',
        'class_group_id', 'nationality', 'phone', 'father_phone', 'mother_phone', 'parent_telegram',
        'place_of_birth', 'address', 'occupation', 'marital_status',
        'en_surname', 'en_given_name', 'kh_surname', 'kh_given_name', 'place_of_birth_en', 'place_of_birth_kh',
        'current_address_en', 'current_address_kh', 'academic_year',
        'absent_option_id', 'paid_option_id', 'account_approval_option_id', 'account_approved_at', 'note',
    ];

    /** Never in JSON: the hash of the student's ID card portal session key. */
    protected $hidden = ['portal_session_hash'];

    protected $fillable = [...self::FORM_FIELDS, 'photo_path', 'photo_uploaded_at', 'card_downloaded_at', 'card_printed_at', 'card_exported_at', 'photo_upload_pass_until', 'portal_sign_ins', 'current_year_level', 'current_semester', 'created_by', 'updated_by'];

    /** Dropdown values shown in the student list. */
    public const LIST_RELATIONS = ['batch', 'degreeType', 'shift', 'major.faculty', 'campus', 'intake', 'classGroup'];

    /** What the ID card needs (the degree type picks the card's colour). */
    public const ID_CARD_RELATIONS = ['batch', 'shift', 'major.faculty', 'campus', 'degreeType'];

    /** Everything the student profile page shows. */
    public const DETAIL_RELATIONS = [
        ...self::LIST_RELATIONS,
        'absentOption', 'paidOption', 'accountApprovalOption', 'previousEducation', 'transfer.newMajor',
        'termRecords.academicYear', 'termRecords.classGroup', 'scholarships',
        'statusHistories.changedBy', 'createdBy', 'campusTransfers.fromCampus', 'campusTransfers.toCampus',
    ];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date',
            'registered_at' => 'date',
            'account_approved_at' => 'date',
            'photo_uploaded_at' => 'datetime',
            'card_downloaded_at' => 'datetime',
            'card_printed_at' => 'datetime',
            'card_exported_at' => 'datetime',
            'photo_upload_pass_until' => 'datetime',
            'portal_sign_ins' => 'integer',
            'portal_last_sign_in_at' => 'datetime',
            'current_year_level' => 'integer',
            'current_semester' => 'integer',
        ];
    }

    // ---- Relations ---------------------------------------------------------

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function degreeType(): BelongsTo
    {
        return $this->belongsTo(DegreeType::class);
    }

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    public function major(): BelongsTo
    {
        return $this->belongsTo(Major::class);
    }

    public function campus(): BelongsTo
    {
        return $this->belongsTo(Campus::class);
    }

    public function intake(): BelongsTo
    {
        return $this->belongsTo(Intake::class);
    }

    public function classGroup(): BelongsTo
    {
        return $this->belongsTo(ClassGroup::class);
    }

    public function absentOption(): BelongsTo
    {
        return $this->belongsTo(LookupOption::class, 'absent_option_id');
    }

    public function paidOption(): BelongsTo
    {
        return $this->belongsTo(LookupOption::class, 'paid_option_id');
    }

    public function accountApprovalOption(): BelongsTo
    {
        return $this->belongsTo(LookupOption::class, 'account_approval_option_id');
    }

    public function termRecords(): HasMany
    {
        return $this->hasMany(StudentTermRecord::class)
            ->orderBy('year_level')->orderBy('semester')->orderBy('id');
    }

    public function subjectResults(): HasMany
    {
        return $this->hasMany(StudentSubjectResult::class);
    }

    public function previousEducation(): HasOne
    {
        return $this->hasOne(StudentPreviousEducation::class);
    }

    public function transfer(): HasOne
    {
        return $this->hasOne(StudentTransfer::class);
    }

    /** Moves between campuses of the school, oldest first. */
    public function campusTransfers(): HasMany
    {
        return $this->hasMany(CampusTransfer::class)->orderBy('id');
    }

    public function scholarships(): HasMany
    {
        return $this->hasMany(StudentScholarship::class)->orderByDesc('approved_at')->orderByDesc('id');
    }

    /** Retake / Add Subject lines (not registrations; not counted in reports). */
    public function retakes(): HasMany
    {
        return $this->hasMany(StudentRetake::class);
    }

    /** Problem notes, newest first. */
    public function problems(): HasMany
    {
        return $this->hasMany(StudentProblem::class)->latest('id');
    }

    public function statusHistories(): HasMany
    {
        return $this->hasMany(StudentStatusHistory::class)->orderByDesc('effective_date')->orderByDesc('id');
    }

    public function activityLogs(): MorphMany
    {
        return $this->morphMany(ActivityLog::class, 'subject')->latest('id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    // ---- Behaviour ---------------------------------------------------------

    /** Age in whole years, calculated from the date of birth so it is never out of date. */
    public function age(): ?int
    {
        return $this->date_of_birth?->age;
    }

    /** Copies year level, semester and group from the latest term record onto the student. */
    public function syncCurrentPlacement(): void
    {
        $latest = $this->termRecords()->reorder()
            ->orderByDesc('year_level')->orderByDesc('semester')->orderByDesc('id')
            ->first();

        $this->forceFill([
            'current_year_level' => $latest?->year_level,
            'current_semester' => $latest?->semester,
            'class_group_id' => $latest?->class_group_id ?? $this->class_group_id,
        ]);

        // Quietly: the term record's own log already records this change.
        if ($this->isDirty()) {
            $this->saveQuietly();
        }
    }

    /** Records a status change in the status history. Call after the new status has been saved. */
    public function logStatusChange(?string $from, ?string $reason, ?string $effectiveDate, ?int $userId): void
    {
        $this->statusHistories()->create([
            'from_status' => $from,
            'to_status' => $this->status,
            'reason' => $reason,
            'effective_date' => $effectiveDate ?? now()->toDateString(),
            'changed_by' => $userId,
        ]);
    }

    // ---- Query filters -----------------------------------------------------

    /** Applies the list screen / report filters. Unknown or empty keys are ignored. */
    public function scopeFilter(Builder $query, array $filters): Builder
    {
        foreach (['batch_id', 'major_id', 'campus_id', 'shift_id', 'degree_type_id', 'intake_id', 'class_group_id', 'status', 'gender'] as $column) {
            if (! empty($filters[$column])) {
                $query->where($column, $filters[$column]);
            }
        }

        // Ticked rows: an array (ID cards) or a comma list in a query string (Excel export).
        if (! empty($filters['ids'])) {
            $ids = is_array($filters['ids']) ? $filters['ids'] : explode(',', $filters['ids']);
            $query->whereIn('id', array_map('intval', $ids));
        }
        if (! empty($filters['year_level'])) {
            $query->where('current_year_level', $filters['year_level']);
        }
        if (! empty($filters['semester'])) {
            $query->where('current_semester', $filters['semester']);
        }
        // Status of the student's current semester (Active, Dropout, Retake Subject...).
        if (! empty($filters['term_status'])) {
            $query->whereHas('termRecords', fn (Builder $q) => $q
                // "active_group" = every status that counts as ACTIVE on the dashboard.
                ->whereIn('status', $filters['term_status'] === 'active_group' ? config('students.active_term_statuses') : [$filters['term_status']])
                ->whereColumn('student_term_records.year_level', 'students.current_year_level')
                ->whereColumn('student_term_records.semester', 'students.current_semester'));
        }
        if (! empty($filters['faculty_id'])) {
            $query->whereIn('major_id', Major::query()->select('id')->where('faculty_id', $filters['faculty_id']));
        }
        if (! empty($filters['registered_from'])) {
            $query->whereDate('registered_at', '>=', $filters['registered_from']);
        }
        if (! empty($filters['registered_to'])) {
            $query->whereDate('registered_at', '<=', $filters['registered_to']);
        }

        if (! empty($filters['search'])) {
            $search = $filters['search'];
            $query->where(function (Builder $q) use ($search) {
                $q->where('student_code', 'like', "%{$search}%")
                    ->orWhere('name_en', 'like', "%{$search}%")
                    ->orWhere('name_kh', 'like', "%{$search}%")
                    ->orWhere('phone', 'like', "%{$search}%");
            });
        }

        return $query;
    }
}
