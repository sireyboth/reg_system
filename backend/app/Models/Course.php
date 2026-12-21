<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** A course in the Academic Setup catalogue. The code is unique and always stored normalized. */
class Course extends Model
{
    public const SOURCE_MANUAL = 'manual';

    public const SOURCE_SCORE_INPUT = 'score_input';

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['credits' => 'float'];
    }

    /** " eng 102 " -> "ENG102": trimmed, no spaces at all, uppercase. */
    public static function normalizeCode(?string $code): string
    {
        return mb_strtoupper(preg_replace('/\s+/u', '', (string) $code));
    }

    /** Trimmed, runs of spaces collapsed to one. Case is kept: it is only ignored when titles are compared. */
    public static function normalizeTitle(?string $title): string
    {
        return trim(preg_replace('/\s+/u', ' ', (string) $title));
    }

    /** True when two titles differ only by case or extra spaces. */
    public static function sameTitle(?string $a, ?string $b): bool
    {
        return mb_strtolower(self::normalizeTitle($a)) === mb_strtolower(self::normalizeTitle($b));
    }

    public function scores(): HasMany
    {
        return $this->hasMany(CertificateSubjectResult::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }
}
