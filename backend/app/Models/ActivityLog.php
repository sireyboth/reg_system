<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One line of the audit log: who did what to which record, and when.
 * `subject` is the record the line is filed under (a student, an exam period, a user...);
 * `record_type`/`record_id` is the row that actually changed (e.g. one of the student's semesters).
 */
class ActivityLog extends Model
{
    public const UPDATED_AT = null;

    /** Value written in place of a hidden attribute (password...) so the log shows it changed, never what to. */
    public const HIDDEN_VALUE = '[hidden]';

    // Listed, not $guarded: with $guarded Eloquent checks keys against a column list it caches once per
    // process, so a column added by a later migration in the same run (tests) was silently dropped.
    protected $fillable = [
        'subject_type', 'subject_id', 'record_type', 'record_id', 'event', 'properties',
        'causer_id', 'causer_name', 'ip_address', 'created_at',
    ];

    protected function casts(): array
    {
        return ['properties' => 'array', 'created_at' => 'datetime'];
    }

    public function causer(): BelongsTo
    {
        return $this->belongsTo(User::class, 'causer_id');
    }

    /**
     * Writes a log line for an action that is not a plain model save (sign-in, export, import...).
     * Who and from where are taken from the current request.
     */
    public static function record(Model $subject, string $recordType, ?int $recordId, string $event, ?array $properties = null, ?int $causerId = null): self
    {
        return static::create([
            'subject_type' => $subject->getMorphClass(),
            'subject_id' => $subject->getKey(),
            'record_type' => $recordType,
            'record_id' => $recordId ?? $subject->getKey(),
            'event' => $event,
            'properties' => $properties,
            'causer_id' => $causerId ?? auth()->id(),
            'ip_address' => request()->ip(), // null when run from an artisan command
            'created_at' => now(),
        ]);
    }
}
