<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Casts\Attribute;
use Illuminate\Support\Carbon;

/**
 * Staff only enter and see the start and end YEAR (start_year / end_year).
 *
 * The start_date / end_date columns stay behind the scenes: the monthly report finds the academic year
 * of a month, and a calendar year alone cannot tell (2026 is in both 2025-2026 and 2026-2027).
 */
class AcademicYear extends LookupModel
{
    protected function casts(): array
    {
        return parent::casts() + ['start_date' => 'date', 'end_date' => 'date', 'is_current' => 'boolean'];
    }

    protected function startYear(): Attribute
    {
        return Attribute::make(
            get: fn () => $this->start_date?->year,
            set: fn ($year) => ['start_date' => $this->dateIn($year, $this->start_date, self::firstDay(...))],
        )->withoutObjectCaching();
    }

    protected function endYear(): Attribute
    {
        return Attribute::make(
            get: fn () => $this->end_date?->year,
            // The last day is the day before the next academic year starts.
            set: fn ($year) => ['end_date' => $this->dateIn($year, $this->end_date, fn (int $y) => self::firstDay($y)->subDay())],
        )->withoutObjectCaching();
    }

    /** API output: the years, never the internal dates. */
    public function attributesToArray(): array
    {
        $data = parent::attributesToArray();
        foreach (['start_date' => 'start_year', 'end_date' => 'end_year'] as $date => $year) {
            // Queries that did not select the dates (the dropdowns) stay as they are.
            if (array_key_exists($date, $data)) {
                $data[$year] = $this->{$year};
                unset($data[$date]);
            }
        }

        return $data;
    }

    /** Keeps the stored date when its year did not change, so saving a year never moves its month. */
    private function dateIn(mixed $year, ?Carbon $stored, callable $default): ?string
    {
        if ($year === null || $year === '') {
            return null;
        }
        $date = $stored?->year === (int) $year ? $stored : $default((int) $year);

        return $date->format($this->getDateFormat());
    }

    private static function firstDay(int $year): Carbon
    {
        return Carbon::create($year, config('students.academic_year_start_month'), 1);
    }
}
