<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** Transfer-in details: មកពីសាលា, ជំនាញចាស់, ជំនាញថ្មី, ឆ្នាំទី, ឆមាសទី */
class StudentTransfer extends Model
{
    use BelongsToStudent;

    public const FIELDS = ['from_school', 'old_major', 'new_major_id', 'entry_year_level', 'entry_semester', 'note'];

    protected $fillable = self::FIELDS;

    protected function casts(): array
    {
        return ['entry_year_level' => 'integer', 'entry_semester' => 'integer'];
    }

    public function newMajor(): BelongsTo
    {
        return $this->belongsTo(Major::class, 'new_major_id');
    }
}
