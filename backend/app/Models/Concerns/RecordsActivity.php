<?php

namespace App\Models\Concerns;

use App\Models\ActivityLog;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Arr;

/**
 * Writes an activity_logs row whenever the model is created, updated or deleted.
 * Related records (term records, scholarships...) override activitySubject() so their
 * changes are logged against the student they belong to.
 */
trait RecordsActivity
{
    /** Columns whose changes are not worth logging. */
    protected static array $activityIgnored = ['created_at', 'updated_at', 'deleted_at', 'created_by', 'updated_by'];

    public static function bootRecordsActivity(): void
    {
        static::created(fn (Model $model) => $model->recordActivity('created'));
        static::updated(fn (Model $model) => $model->recordActivity('updated'));
        static::deleted(fn (Model $model) => $model->recordActivity('deleted'));

        if (method_exists(static::class, 'restored')) {
            static::restored(fn (Model $model) => $model->recordActivity('restored'));
        }
    }

    protected function activitySubject(): Model
    {
        return $this;
    }

    /** Extra words stored with each log row (e.g. the subject of a score), so the log reads without joins. */
    protected function activityContext(): array
    {
        return [];
    }

    public function recordActivity(string $event): void
    {
        $properties = null;

        if ($event === 'created') {
            $properties = ['new' => Arr::except($this->getAttributes(), static::$activityIgnored)];
        } elseif ($event === 'updated') {
            $new = Arr::except($this->getChanges(), static::$activityIgnored);
            // An update that only touched ignored columns (timestamps, soft delete) is not logged.
            if ($new === []) {
                return;
            }
            $properties = ['old' => array_intersect_key($this->getRawOriginal(), $new), 'new' => $new];
        }

        if ($context = $this->activityContext()) {
            $properties = [...($properties ?? []), 'context' => $context];
        }

        $subject = $this->activitySubject();

        ActivityLog::create([
            'subject_type' => $subject->getMorphClass(),
            'subject_id' => $subject->getKey(),
            'record_type' => class_basename($this),
            'record_id' => $this->getKey(),
            'event' => $event,
            'properties' => $properties,
            'causer_id' => auth()->id(),
            'created_at' => now(),
        ]);
    }
}
