<?php

namespace App\Models\Attendance;

use App\Models\AcademicYear;
use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One semester of the academic calendar, for every year level (year_level 0) or for one of them. */
class AttendanceTerm extends Model
{
    use RecordsActivity;

    /** The dates a class takes from its term. */
    public const DATES = ['starts_on', 'ends_on', 'makeup_starts_on', 'makeup_ends_on'];

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'academic_year_id' => 'integer',
            'semester' => 'integer',
            'year_level' => 'integer',
            ...array_fill_keys(self::DATES, 'date:Y-m-d'),
        ];
    }

    /** @return array<string, string|null> each date as Y-m-d */
    public function dates(): array
    {
        return array_combine(self::DATES, array_map(fn ($d) => $this->{$d}?->format('Y-m-d'), self::DATES));
    }

    public function academicYear(): BelongsTo
    {
        return $this->belongsTo(AcademicYear::class);
    }

    public function classes(): HasMany
    {
        return $this->hasMany(AttendanceClass::class);
    }
}
