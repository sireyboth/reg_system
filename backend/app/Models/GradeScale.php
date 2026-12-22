<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One row of the grade scale: scores from min_score up (to the next row) get this letter and grade point. */
class GradeScale extends Model
{
    protected $table = 'grade_scale';

    public $timestamps = false;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['min_score' => 'float', 'grade_point' => 'float'];
    }
}
