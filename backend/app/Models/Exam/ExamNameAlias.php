<?php

namespace App\Models\Exam;

use Illuminate\Database\Eloquent\Model;

/** A name as written in an import file, remembered against the lecturer or subject it means. */
class ExamNameAlias extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    public static function normalise(string $name): string
    {
        return mb_strtolower(trim(preg_replace('/\s+/u', ' ', $name)));
    }
}
