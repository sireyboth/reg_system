<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;
use App\Services\Certificates\PlaceText;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\SoftDeletes;

/**
 * Everything a certificate needs, typed by hand from the school (WU) system: student details, payments per
 * semester, scores per semester and the two registers. Not linked to the students table (see the migrations).
 * paid_through and scored_through are never stored: App\Services\Certificates calculates them.
 */
class CertificateRecord extends Model
{
    use RecordsActivity, SoftDeletes;

    /** The 14 fields a certificate needs (the page shows "X of 14"): key => label. Keep in step with the frontend. */
    public const REQUIRED = [
        'en_surname' => 'English surname',
        'en_given_name' => 'English given name',
        'kh_surname' => 'Khmer surname',
        'kh_given_name' => 'Khmer given name',
        'student_code' => 'Student ID',
        'batch' => 'Batch',
        'date_of_birth' => 'Date of birth',
        'place_of_birth' => 'Place of birth',
        'current_address' => 'Current address',
        'major' => 'Major',
        'academic_year' => 'Academic year',
        'gender' => 'Sex',
        'nationality' => 'Nationality',
        'degree' => 'Degree',
    ];

    /** What the details form may write. */
    public const FIELDS = [
        'student_code', 'en_surname', 'en_given_name', 'kh_surname', 'kh_given_name', 'gender', 'date_of_birth', 'nationality',
        'place_of_birth_province_id', 'place_of_birth_other_en', 'place_of_birth_other_kh',
        'current_address_province_id', 'current_address_other_en', 'current_address_other_kh',
        'batch', 'major', 'degree', 'academic_year', 'exam_date', 'note',
    ];

    protected $guarded = ['id', 'created_at', 'updated_at', 'deleted_at'];

    protected function casts(): array
    {
        return [
            'date_of_birth' => 'date:Y-m-d',
            'exam_date' => 'date:Y-m-d',
            'paid_semesters' => 'array',
            'transferred_from' => 'array',
            'in_register_in' => 'boolean',
            'in_register_out' => 'boolean',
        ];
    }

    /**
     * Institution per transferred year: [year => name]. Blank names are dropped, so "has an entry" means transferred.
     *
     * @return array<int, string>
     */
    public function transfers(): array
    {
        $out = [];
        foreach ($this->transferred_from ?? [] as $year => $name) {
            if (is_string($name) && trim($name) !== '') {
                $out[(int) $year] = trim($name);
            }
        }
        ksort($out);

        return $out;
    }

    public function results(): HasMany
    {
        return $this->hasMany(CertificateSubjectResult::class)->orderBy('semester_no')->orderBy('position')->orderBy('id');
    }

    public function placeOfBirthProvince(): BelongsTo
    {
        return $this->belongsTo(Province::class, 'place_of_birth_province_id');
    }

    public function currentAddressProvince(): BelongsTo
    {
        return $this->belongsTo(Province::class, 'current_address_province_id');
    }

    /** The printed place of birth {en, kh}, or null when not set (see PlaceText). */
    public function placeOfBirth(): ?array
    {
        return PlaceText::resolve($this->placeOfBirthProvince, $this->place_of_birth_other_en, $this->place_of_birth_other_kh);
    }

    public function currentAddress(): ?array
    {
        return PlaceText::resolve($this->currentAddressProvince, $this->current_address_other_en, $this->current_address_other_kh);
    }

    /**
     * The values the "14 required fields" check reads: the typed details, plus place_of_birth and current_address
     * as their printed English text. Works on an unsaved record too (CertificateRecord::make($form)).
     */
    public function detailValues(): array
    {
        return [
            ...$this->only(self::FIELDS),
            'date_of_birth' => $this->date_of_birth?->toDateString(),
            'place_of_birth' => $this->placeOfBirth()['en'] ?? null,
            'current_address' => $this->currentAddress()['en'] ?? null,
        ];
    }

    public function letters(): HasMany
    {
        return $this->hasMany(Letter::class);
    }

    /** 'associate' / 'bachelor', or null when the typed degree is empty or not one of them ("degree not set"). */
    public static function degreeKind(?string $degree): ?string
    {
        $text = mb_strtolower(trim((string) $degree));
        foreach (array_keys(config('students.certificates.degrees')) as $kind) {
            if ($text !== '' && str_contains($text, $kind)) {
                return $kind;
            }
        }

        return null;
    }

    public function kind(): ?string
    {
        return self::degreeKind($this->degree);
    }

    /** "Associate" / "Bachelor" for a known degree, otherwise null. */
    public function degreeLabel(): ?string
    {
        return $this->kind() ? config("students.certificates.degrees.{$this->kind()}.label") : null;
    }

    /** Required details that are still empty: key => label. A degree that is not Associate or Bachelor counts as empty. */
    public function missingDetails(): array
    {
        return self::missingFrom($this->detailValues());
    }

    /** Same check for plain values (also used on an unsaved form). */
    public static function missingFrom(array $values): array
    {
        $missing = [];
        foreach (self::REQUIRED as $key => $label) {
            $value = $key === 'degree' ? self::degreeKind($values[$key] ?? null) : trim((string) ($values[$key] ?? ''));
            if ($value === null || $value === '') {
                $missing[$key] = $label;
            }
        }

        return $missing;
    }
}
