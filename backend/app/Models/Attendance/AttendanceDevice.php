<?php

namespace App\Models\Attendance;

use Illuminate\Database\Eloquent\Model;

/**
 * The one phone a student ID is linked to for attendance. The phone keeps a random token; only its
 * sha256 is stored. The registrar removes the link when a student changes phone.
 */
class AttendanceDevice extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['linked_at' => 'datetime', 'last_used_at' => 'datetime', 'is_new' => 'boolean'];
    }
}
