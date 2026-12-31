<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use App\Models\Scopes\CampusScope;
use Illuminate\Database\Eloquent\Attributes\ScopedBy;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;

/**
 * An outgoing letter with its register number ("1713/26"). Never deleted: a cancelled letter keeps its number.
 *
 * The person's details are a SNAPSHOT (snap_* columns) of what was printed, taken when the number was taken.
 * They are never read back from the student record, so editing a student later cannot change an old letter.
 * `recipient` holds the English name (or the addressee of a letter that is not about a student).
 */
#[ScopedBy([CampusScope::class])]
class Letter extends Model
{
    use RecordsActivity;

    /** What the add / edit form may write. Number, year and status are set by the system. */
    public const FORM_FIELDS = ['letter_type', 'copy_of_type', 'certificate_record_id', 'recipient', 'subject', 'urgent', 'language', 'signer_position', 'signer_name', 'signer_name_kh', 'status_year', 'campus_id', 'note', 'issue_date', 'printed_at'];

    protected $guarded = ['id', 'created_at', 'updated_at'];


    protected function casts(): array
    {
        return [
            'year' => 'integer',
            'number' => 'integer',
            'urgent' => 'boolean',
            'issue_date' => 'date',
            'printed_at' => 'date',
            'cancelled_at' => 'datetime',
            'done_at' => 'datetime',
            'snap_date_of_birth' => 'date',
            'snap_transcript' => 'array',
            'snap_status' => 'array',
            'snap_provisional' => 'array',
            'status_year' => 'integer',
        ];
    }

    /**
     * done_at = when the letter was finished, counted by the monthly Certificate Letters report. Kept here so every
     * status change follows one rule. Only In progress -> Done sets it, so a rejected reissue (back to Done) keeps the
     * first date (or none), and Reissue pending, Replaced and Cancelled leave it alone. Going back to In progress
     * clears it. The importer bulk-inserts (no model events), so it sets done_at itself.
     */
    protected static function booted(): void
    {
        static::saving(function (Letter $letter) {
            if (! $letter->isDirty('status')) {
                return;
            }
            if ($letter->status === 'in_progress') {
                $letter->done_at = null;
            } elseif ($letter->status === 'done' && (! $letter->exists || $letter->getOriginal('status') === 'in_progress')) {
                $letter->done_at ??= now();
            }
        });
    }

    // The status change itself is logged; the date that follows from it is not a separate change.
    protected function activityIgnoredColumns(): array
    {
        return ['done_at'];
    }

    // The log is kept against the certificate record when there is one, otherwise the letter (an old letter
    // may still have only a student). Each letter's own history is read by record, see LetterController::activity().
    protected function activitySubject(): Model
    {
        return $this->certificateRecord ?? $this->student ?? $this;
    }

    protected function activityContext(): array
    {
        return ['letter' => $this->reference()];
    }

    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class)->withTrashed();
    }

    public function certificateRecord(): BelongsTo
    {
        return $this->belongsTo(CertificateRecord::class)->withTrashed();
    }

    public function campus(): BelongsTo
    {
        return $this->belongsTo(Campus::class);
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** The letter this one replaced (reissue). */
    public function replaces(): BelongsTo
    {
        return $this->belongsTo(self::class, 'replaces_letter_id')->withoutGlobalScopes();
    }

    /** The letter that replaced this one (the newest, if a replacement was cancelled and reissued again). */
    public function replacedBy(): HasOne
    {
        return $this->hasOne(self::class, 'replaces_letter_id')->withoutGlobalScopes()->latest('id');
    }

    /** The open reissue request, if any. */
    public function pendingReissue(): HasOne
    {
        return $this->hasOne(LetterReissueRequest::class)->where('status', 'pending');
    }

    public function reissueRequests(): HasMany
    {
        return $this->hasMany(LetterReissueRequest::class)->latest('id');
    }

    /** "1713/26" */
    public static function format(int $number, int $year): string
    {
        return sprintf('%04d/%02d', $number, $year % 100);
    }

    public function reference(): string
    {
        return self::format($this->number, $this->year);
    }

    /** The details printed on the letter (the snapshot), for the list, the detail view and the Excel export. */
    public function person(): array
    {
        return [
            'name' => $this->recipient,
            'name_kh' => $this->snap_name_kh,
            'en_surname' => $this->snap_en_surname,
            'en_given_name' => $this->snap_en_given_name,
            'kh_surname' => $this->snap_kh_surname,
            'kh_given_name' => $this->snap_kh_given_name,
            'sex' => $this->snap_sex,
            'student_code' => $this->snap_student_code,
            'batch' => $this->snap_batch,
            'major' => $this->snap_major,
            'major_kh' => $this->snap_major_kh,
            'faculty' => $this->snap_faculty,
            'phone' => $this->snap_phone,
            'date_of_birth' => $this->snap_date_of_birth?->toDateString(),
            'place_of_birth_en' => $this->snap_place_of_birth_en,
            'place_of_birth_kh' => $this->snap_place_of_birth_kh,
            'current_address_en' => $this->snap_current_address_en,
            'current_address_kh' => $this->snap_current_address_kh,
            'academic_year' => $this->snap_academic_year,
            'nationality' => $this->snap_nationality,
            'degree' => $this->snap_degree,
        ];
    }
}
