<?php

namespace App\Models\Attendance;

use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;

/** Permission for one more scan of one student in one session of the day. Used up by the next scan. */
class AttendanceRescan extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['used_at' => 'datetime'];
    }

    /** Not used yet, for the session that is running. */
    public function scopeWaiting(Builder $query, int $sessionId, int $period): void
    {
        $query->where('attendance_session_id', $sessionId)->where('period', $period)->whereNull('used_at');
    }
}
