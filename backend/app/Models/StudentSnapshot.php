<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** The student list as it was in one month (see MonthlySnapshotTaker). */
class StudentSnapshot extends Model
{
    protected $fillable = ['month', 'row_count', 'note', 'taken_by', 'taken_at'];

    protected function casts(): array
    {
        return ['taken_at' => 'datetime', 'row_count' => 'integer'];
    }

    public function rows(): HasMany
    {
        return $this->hasMany(StudentSnapshotRow::class);
    }

    public function takenBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'taken_by');
    }
}
