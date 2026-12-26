<?php

namespace App\Models\Attendance;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One meeting of a class on one date. Open while the lecturer shows the QR code; closed afterwards. */
class AttendanceSession extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    /** The QR signing secret never leaves the server. */
    protected $hidden = ['secret'];

    protected function casts(): array
    {
        return [
            'starts_at' => 'datetime',
            'ends_at' => 'datetime',
            'opened_at' => 'datetime',
            'closed_at' => 'datetime',
            'period_starts' => 'array',
            'chosen_period' => 'integer',
        ];
    }

    public function isOpen(): bool
    {
        return $this->opened_at !== null && $this->closed_at === null;
    }

    /** "Make-up" / "Substitute"; null on a normal class day. */
    public function kindText(): ?string
    {
        return config("attendance.day_kinds.{$this->kind}.en");
    }

    public function attendanceClass(): BelongsTo
    {
        return $this->belongsTo(AttendanceClass::class);
    }

    public function records(): HasMany
    {
        return $this->hasMany(AttendanceRecord::class);
    }
}
