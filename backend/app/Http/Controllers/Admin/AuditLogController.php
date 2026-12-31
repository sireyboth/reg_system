<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Exam\ExamPeriod;
use App\Models\Student;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\Relation;
use Illuminate\Database\Eloquent\SoftDeletes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use Illuminate\Validation\Rule;

/**
 * Administration > Audit Log: every logged change across the system, newest first. Read only.
 * Routes are guarded by permission:audit-log.view in routes/api.php.
 *
 * The lines are written by the RecordsActivity trait (model saves) and ActivityLog::record()
 * (sign-ins, imports, exports, access changes).
 */
class AuditLogController extends Controller
{
    /** record_type => area, for the Area filter. A type missing here still shows under "All areas". */
    private const AREAS = [
        'students' => ['Student', 'StudentTermRecord', 'StudentScholarship', 'StudentPreviousEducation', 'StudentTransfer', 'CampusTransfer', 'CampusTransferExport',
            'StudentRetake', 'StudentProblem', 'StudentPhoto', 'StudentCardOutput', 'StudentImport', 'StudentExport', 'IdCardExport', 'IdCardSettings'],
        'exams' => ['ExamPeriod', 'ExamCandidate', 'ExamRegistration', 'ExamRoom', 'Lecturer', 'ExamSubject'],
        'setup' => ['AcademicYear', 'Batch', 'Campus', 'ClassGroup', 'DegreeType', 'Faculty', 'Intake', 'LookupOption', 'Major', 'Shift'],
        'users' => ['User', 'UserAccess', 'Role', 'RolePermissions', 'AuditLog'],
        'student-home' => ['HomeNotice', 'HomeNoticeExport', 'OfficeInfo'],
        'sign-ins' => ['Session'],
    ];

    private const EVENTS = ['created', 'updated', 'deleted', 'restored', 'login', 'login_failed', 'logout', 'imported', 'exported', 'pruned'];

    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'user_id' => ['nullable', 'integer'],
            'area' => ['nullable', Rule::in(array_keys(self::AREAS))],
            'event' => ['nullable', Rule::in(self::EVENTS)],
            // Exact instants: the page turns the picked local days into UTC bounds.
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:10', 'max:100'],
        ]);

        $logs = $this->visible($request)
            ->with('causer:id,name')
            ->when($filters['user_id'] ?? null, fn (Builder $q, $id) => $q->where('causer_id', (int) $id))
            ->when($filters['area'] ?? null, fn (Builder $q, string $area) => $q->whereIn('record_type', self::AREAS[$area]))
            ->when($filters['event'] ?? null, fn (Builder $q, string $event) => $q->where('event', $event))
            ->when($filters['from'] ?? null, fn (Builder $q, string $from) => $q->where('created_at', '>=', Carbon::parse($from)->utc()))
            ->when($filters['to'] ?? null, fn (Builder $q, string $to) => $q->where('created_at', '<', Carbon::parse($to)->utc()))
            ->when($filters['search'] ?? null, fn (Builder $q, string $term) => $this->search($q, trim($term)))
            ->latest('id')
            ->paginate($filters['per_page'] ?? 30);

        $subjects = $this->subjects($logs->getCollection());

        return response()->json([
            'data' => $logs->getCollection()->map(fn (ActivityLog $log) => [
                'id' => $log->id,
                'event' => $log->event,
                'record_type' => $log->record_type,
                'record_id' => $log->record_id,
                'area' => $this->areaOf($log->record_type),
                'subject' => $this->subjectFor($log, $subjects),
                'old' => $log->properties['old'] ?? null,
                'new' => $log->properties['new'] ?? null,
                'causer' => $log->causer_id || $log->causer_name
                    ? ['id' => $log->causer_id, 'name' => $log->causer?->name ?? $log->causer_name, 'deleted' => ! $log->causer]
                    : null,
                'ip_address' => $log->ip_address,
                'created_at' => $log->created_at?->toIso8601String(),
            ])->values(),
            'meta' => [
                'current_page' => $logs->currentPage(),
                'last_page' => $logs->lastPage(),
                'per_page' => $logs->perPage(),
                'total' => $logs->total(),
            ],
        ]);
    }

    /** Counts for the cards at the top of the page, and the people for the User filter. */
    public function summary(Request $request): JsonResponse
    {
        $day = now()->subDay();
        $week = now()->subDays(7);

        // One pass over the last 7 days instead of one query per card.
        $row = $this->visible($request)->where('created_at', '>=', $week)
            ->selectRaw('COUNT(*) AS week_total')
            ->selectRaw('SUM(CASE WHEN created_at >= ? THEN 1 ELSE 0 END) AS day_total', [$day])
            ->selectRaw('COUNT(DISTINCT CASE WHEN created_at >= ? THEN causer_id END) AS day_users', [$day])
            ->selectRaw("SUM(CASE WHEN event = 'deleted' THEN 1 ELSE 0 END) AS week_deleted")
            ->selectRaw("SUM(CASE WHEN event = 'login_failed' THEN 1 ELSE 0 END) AS week_failed_logins")
            ->toBase()->first();

        return response()->json([
            'stats' => [
                'day_total' => (int) $row->day_total,
                'day_users' => (int) $row->day_users,
                'week_total' => (int) $row->week_total,
                'week_deleted' => (int) $row->week_deleted,
                'week_failed_logins' => (int) $row->week_failed_logins,
            ],
            'users' => User::query()->orderBy('name')->get(['id', 'name']),
        ]);
    }

    /**
     * Log lines the signed-in user may read. A user limited to some campuses must not learn about
     * students or exam periods of other campuses through the log, so lines filed under those are
     * kept only when the record itself is visible to them (the models' CampusScope does the check).
     */
    private function visible(Request $request): Builder
    {
        $query = ActivityLog::query();

        if ($request->user()->campusIds() !== null) {
            foreach ([Student::withTrashed(), ExamPeriod::query()] as $scoped) {
                $type = $scoped->getModel()->getMorphClass();
                $query->where(fn (Builder $q) => $q->where('subject_type', '!=', $type)
                    ->orWhereIn('subject_id', $scoped->select($scoped->getModel()->getQualifiedKeyName())));
            }
        }

        return $query;
    }

    /** Matches the person who made the change, or the student the line is about (ID or name). */
    private function search(Builder $query, string $term): void
    {
        $like = "%{$term}%"; // same plain LIKE as the student list search

        $query->where(fn (Builder $q) => $q
            ->whereIn('causer_id', User::where('name', 'like', $like)->select('id'))
            ->orWhere('causer_name', 'like', $like)
            ->orWhere(fn (Builder $s) => $s
                ->where('subject_type', (new Student)->getMorphClass())
                ->whereIn('subject_id', Student::withTrashed()
                    ->where(fn (Builder $w) => $w->where('student_code', 'like', $like)
                        ->orWhere('name_en', 'like', $like)
                        ->orWhere('name_kh', 'like', $like))
                    ->select('students.id'))));
    }

    /**
     * The records the page's lines are filed under, loaded with one query per type.
     *
     * @return array<string, Collection<int, Model>> morph type => records by id
     */
    private function subjects(Collection $logs): array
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
    private function subjectFor(ActivityLog $log, array $subjects): array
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

        $name = $value('name_en') ?? $value('name') ?? $value('title') ?? $value('name_kh') ?? $value('full_name');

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

    private function areaOf(string $recordType): ?string
    {
        foreach (self::AREAS as $area => $types) {
            if (in_array($recordType, $types, true)) {
                return $area;
            }
        }

        return null;
    }
}
