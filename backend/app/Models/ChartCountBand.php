<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A student-count range and its colour in the report charts (see the chart_count_bands migration). */
class ChartCountBand extends Model
{
    protected $fillable = ['min_students', 'color', 'label'];

    protected function casts(): array
    {
        return ['min_students' => 'integer'];
    }

    /** @return list<array{min_students: int, color: string, label: string|null}> */
    public static function listed(): array
    {
        return static::query()->orderBy('min_students')->get(['min_students', 'color', 'label'])->toArray();
    }
}
