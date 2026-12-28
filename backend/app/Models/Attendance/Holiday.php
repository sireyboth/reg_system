<?php

namespace App\Models\Attendance;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;

/** One day of public holiday, for every batch. */
class Holiday extends Model
{
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d'];
    }

    /** What the calendar pages show, in date order. */
    public static function rows(): array
    {
        return static::query()->orderBy('date')->get()
            ->map(fn (Holiday $h) => ['id' => $h->id, 'date' => $h->date->format('Y-m-d'), 'name_en' => $h->name_en, 'name_km' => $h->name_km])
            ->all();
    }
}
