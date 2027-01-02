<?php

namespace App\Models\Concerns;

use App\Models\ActivityLog;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Arr;

/**
 * Writes an activity_logs row whenever the model is created, updated or deleted.
 * Related records (term records, scholarships...) override activitySubject() so their
 * changes are logged against the student they belong to.
 *
 * Hidden attributes ($hidden, e.g. a password) are never written: the log only says they changed.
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

    /** Extra columns a model does not want logged (e.g. a sign-in timestamp). */
    protected function activityIgnoredColumns(): array
    {
        return [];
    }

    /**
     * The values as they should read in the log. A model overrides this when a column alone says nothing
     * to staff (an id with no list behind it, a JSON list).
     */
    protected function activityValues(array $values): array
    {
        return $values;
    }

    public function recordActivity(string $event): void
    {
        $ignored = [...static::$activityIgnored, ...$this->activityIgnoredColumns()];
        $properties = null;

        if ($event === 'created') {
            $properties = ['new' => $this->maskHidden($this->activityValues(Arr::except($this->getAttributes(), $ignored)))];
        } elseif ($event === 'updated') {
            $new = Arr::except($this->getChanges(), $ignored);
            // An update that only touched ignored columns (timestamps, soft delete) is not logged.
            if ($new === []) {
                return;
            }
            $old = $this->activityValues(array_intersect_key($this->getRawOriginal(), $new));
            // Written differently but the same to read (08:00 and 08:00:00) is not a change.
            $new = array_filter($this->activityValues($new), fn ($value, $key) => ! array_key_exists($key, $old) || $old[$key] !== $value, ARRAY_FILTER_USE_BOTH);
            if ($new === []) {
                return;
            }
            $properties = [
                'old' => $this->maskHidden(array_intersect_key($old, $new)),
                'new' => $this->maskHidden($new),
            ];
        } elseif ($event === 'deleted') {
            // What the record was, so the audit log can still name it once the row is gone.
            $properties = ['old' => $this->maskHidden($this->activityValues(Arr::except($this->getRawOriginal(), $ignored)))];
        }

        if ($context = $this->activityContext()) {
            $properties = [...($properties ?? []), 'context' => $context];
        }

        ActivityLog::record($this->activitySubject(), class_basename($this), $this->getKey(), $event, $properties);
    }

    private function maskHidden(array $values): array
    {
        foreach (array_intersect(array_keys($values), $this->getHidden()) as $key) {
            $values[$key] = ActivityLog::HIDDEN_VALUE;
        }

        return $values;
    }
}
