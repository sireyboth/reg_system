<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A note about a student's problem; open until someone marks it solved. */
class StudentProblem extends Model
{
    use BelongsToStudent;

    protected $fillable = ['note', 'solved_at', 'solved_by', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return ['solved_at' => 'datetime'];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function solver(): BelongsTo
    {
        return $this->belongsTo(User::class, 'solved_by');
    }
}
