<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** A colour an admin picked for a faculty, major, shift or major-in-a-shift in the report charts. */
class ChartColor extends Model
{
    public const SUBJECT_TYPES = ['faculty', 'major', 'shift'];

    protected $fillable = ['subject_type', 'subject_id', 'shift_id', 'color'];

    protected function casts(): array
    {
        return ['subject_id' => 'integer', 'shift_id' => 'integer'];
    }
}
