<?php

namespace App\Models\Attendance;

use Illuminate\Database\Eloquent\Model;

/** One student in one session of a day: a refusal the lecturer can enable them after. */
class AttendanceScanBlock extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['guest_at' => 'datetime'];
    }
}
