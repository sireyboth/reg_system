<?php

namespace App\Services\AuditLog;

use App\Models\ActivityLog;
use App\Models\StudentTermRecord;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Support\Arr;
use Illuminate\Support\Collection;

/** What audit log lines are about. Used by the Audit Log page and its Excel export, so both say the same. */
class AuditLines
{
    /** Where a student is placed at registration. */
    public const PLACEMENT = ['major_id', 'batch_id', 'campus_id', 'shift_id', 'current_year_level', 'current_semester'];

    /**
     * The records the page's lines are filed under, loaded with one query per type.
     *
     * @return array<string, Collection<int, Model>> morph type => records by id
     */
    public function subjects(Collection $logs): array
    {
        $loaded = [];
        foreach ($logs->groupBy('subject_type') as $type => $lines) {
            $class = Relation::getMorphedModel($type) ?? $type;
            if (! is_subclass_of($class, Model::class)) {
                continue;
            }
            $query = $class::query();
            if (in_array(SoftDeletes::class, class_uses_recursive($class), true)) {
                $query->withTrashed();
            }
            $loaded[$type] = $query->findMany($lines->pluck('subject_id')->unique()->values())->keyBy('id');
        }

        return $loaded;
    }

    /** What the line is about, as the page shows it. Falls back to the logged values once the record is gone. */
    public function subjectFor(ActivityLog $log, array $subjects): array
    {
        $record = $subjects[$log->subject_type][$log->subject_id] ?? null;
        $kind = match (class_basename(Relation::getMorphedModel($log->subject_type) ?? $log->subject_type)) {
            'Student' => 'student',
            'ExamPeriod' => 'exam_period',
            'User' => 'user',
            'Role' => 'role',
            default => 'other',
        };

        // A deleted record's last values are in the line itself (RecordsActivity keeps them on delete),
        // but only when the line is about the subject itself, not one of its related rows.
        $isRecord = $log->record_type === class_basename($log->subject_type);
        $own = $isRecord ? ($log->properties['old'] ?? $log->properties['new'] ?? []) : [];
        $value = fn (string $key) => $record?->getAttribute($key) ?? ($own[$key] ?? null);

        $name = $value('name_en') ?? $value('name') ?? $value('title') ?? $value('name_kh') ?? $value('full_name') ?? $value('subject'); // subject: an attendance class

        return [
            'type' => $kind,
            'id' => $log->subject_id,
            'label' => $name ?? $value('code') ?? '#'.$log->subject_id,
            'code' => $kind === 'student' ? $value('student_code') : null,
            // True when the changed row is this record itself, false for one of its related rows (a semester...).
            'is_record' => $isRecord,
            // Only link to records that still exist (a soft-deleted student still has a page).
            'exists' => $record !== null,
        ];
    }

    /**
     * Year and semester of each semester line, by line id. An edit's line holds only the fields that changed,
     * so they are read from the semester itself, in one query. A line whose semester is gone is left out,
     * unless the line still holds them.
     *
     * @return array<int, array{year_level: int, semester: int}>
     */
    public function terms(Collection $logs): array
    {
        $lines = $logs->where('record_type', 'StudentTermRecord');
        $records = $lines->isEmpty() ? collect() : StudentTermRecord::query()
            ->findMany($lines->pluck('record_id')->unique()->values(), ['id', 'year_level', 'semester'])->keyBy('id');

        $terms = [];
        foreach ($lines as $log) {
            // The line's own values first: they are what the semester was at that moment.
            $values = [...($records->get($log->record_id)?->getAttributes() ?? []), ...($log->properties['old'] ?? []), ...($log->properties['new'] ?? [])];
            if (isset($values['year_level'], $values['semester'])) {
                $terms[$log->id] = ['year_level' => (int) $values['year_level'], 'semester' => (int) $values['semester']];
            }
        }

        return $terms;
    }

    /**
     * The student's placement on an enrollment line, as it was registered. A restored student's line holds
     * no values, so theirs is where they are now. Null for every other line.
     */
    public function placement(ActivityLog $log, array $subjects): ?array
    {
        if ($log->record_type !== 'Student' || ! in_array($log->event, ['created', 'restored'], true)) {
            return null;
        }
        $student = $subjects[$log->subject_type][$log->subject_id] ?? null;
        $values = $log->properties['new'] ?? $student?->getAttributes() ?? [];

        return Arr::only($values, self::PLACEMENT) ?: null;
    }
}
