<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** The Year 1 payment board of one batch as saved on one day (see YearOneBoard). Every campus. */
class YearOneRecord extends Model
{
    protected $fillable = ['date', 'batch_id', 'data'];

    protected function casts(): array
    {
        return ['date' => 'date:Y-m-d', 'data' => 'array'];
    }
}
