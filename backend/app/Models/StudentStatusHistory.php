<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

class StudentStatusHistory extends Model
{
    protected $fillable = ['student_id', 'from_status', 'to_status', 'reason', 'effective_date', 'changed_by'];

    protected function casts(): array
    {
        return ['effective_date' => 'date'];
    }

    public function changedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'changed_by');
    }
}
