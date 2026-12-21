<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** Last letter number taken in a year. Locked while a number is taken (see LetterNumbering). */
class LetterCounter extends Model
{
    protected $primaryKey = 'year';

    public $incrementing = false;

    protected $guarded = [];

    protected function casts(): array
    {
        return ['year' => 'integer', 'last_number' => 'integer'];
    }
}
