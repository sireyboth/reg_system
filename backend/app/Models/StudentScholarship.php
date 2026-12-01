<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;

class StudentScholarship extends Model
{
    use BelongsToStudent;

    public const FIELDS = ['source', 'discount', 'scholarship_type', 'given_by', 'year_level', 'semester', 'is_approved', 'approved_at', 'note'];

    protected $fillable = self::FIELDS;

    protected function casts(): array
    {
        return ['year_level' => 'integer', 'semester' => 'integer', 'is_approved' => 'boolean', 'approved_at' => 'date'];
    }
}
