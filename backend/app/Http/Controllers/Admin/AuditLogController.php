<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Attendance\AttendanceClass;
use App\Models\Exam\ExamPeriod;
use App\Models\Student;
use App\Models\User;
use App\Services\AuditLog\AuditLines;
use App\Services\AuditLog\AuditLogExporter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Arr;
use Illuminate\Support\Carbon;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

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
        'attendance' => ['AttendanceClass', 'AttendanceRecord', 'AttendanceGrade', 'AttendanceTerm', 'AcademicEvent', 'Holiday'],
        'setup' => ['AcademicYear', 'Batch', 'Campus', 'ClassGroup', 'DegreeType', 'Faculty', 'Intake', 'LookupOption', 'Major', 'Shift'],
        'users' => ['User', 'UserAccess', 'Role', 'RolePermissions', 'AuditLog', 'AuditLogExport'],
        'student-home' => ['HomeNotice', 'HomeNoticeExport', 'OfficeInfo'],
        'sign-ins' => ['Session'],
    ];

    /** The tabs of the page that follow one field of the student: tab => the field that changed. */
    private const FIELD_CATEGORIES = [
        'shift' => 'shift_id',
        'major' => 'major_id',
        'batch' => 'batch_id',
    ];

    private const CATEGORIES = ['enrollment', 'shift', 'major', 'batch', 'campus', 'status', 'scholarship', 'deleted'];

    private const EVENTS = ['created', 'updated', 'deleted', 'restored', 'login', 'login_failed', 'logout', 'imported', 'exported', 'pruned'];

    /** More lines than this would take too long to write in one request: the office picks dates instead. */
    private const EXPORT_LIMIT = 50000;

    public function index(Request $request, AuditLines $lines): JsonResponse
    {
        $filters = $this->filters($request);
        $logs = $this->filtered($request, $filters)->with('causer:id,name')->latest('id')->paginate($filters['per_page'] ?? 30);
        $subjects = $lines->subjects($logs->getCollection());
        $terms = $lines->terms($logs->getCollection());

        return response()->json([
            'data' => $logs->getCollection()->map(fn (ActivityLog $log) => [
                'id' => $log->id,
                'event' => $log->event,
                'record_type' => $log->record_type,
                'record_id' => $log->record_id,
                'area' => $this->areaOf($log->record_type),
                'subject' => $lines->subjectFor($log, $subjects),
                'old' => $log->properties['old'] ?? null,
                'new' => $log->properties['new'] ?? null,
                // For a semester line: which year and semester it is.
                'term' => $terms[$log->id] ?? null,
                // For a new or restored student: the major, batch, campus and shift they are in.
                'placement' => $lines->placement($log, $subjects),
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

    /** The open tab as .xlsx, with the same search and filters as on screen. */
    public function export(Request $request, AuditLogExporter $exporter): BinaryFileResponse
    {
        $filters = $this->filters($request);
        $query = $this->filtered($request, $filters);
        $category = $filters['category'] ?? null;
        $rows = (clone $query)->count();
        abort_if($rows > self::EXPORT_LIMIT, 422, 'Too many lines for one file ('.number_format($rows).'). Choose a shorter From and To, at most '.number_format(self::EXPORT_LIMIT).' lines.');

        @set_time_limit(280); // below the site's proxy timeout
        $path = tempnam(sys_get_temp_dir(), 'audit-log').'.xlsx';
        $exporter->write($query, $category, $path);
        // Written after the file, so the export does not list itself.
        ActivityLog::record($request->user(), 'AuditLogExport', null, 'exported', ['new' => [
            'rows' => $rows, 'filters' => array_filter(Arr::except($filters, ['page', 'per_page'])),
        ]]);

        return response()->download($path, 'audit-log-'.($category ?? 'all').'-'.now(config('attendance.timezone'))->format('Y-m-d-His').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function filters(Request $request): array
    {
        return $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'user_id' => ['nullable', 'integer'],
            'area' => ['nullable', Rule::in(array_keys(self::AREAS))],
            'event' => ['nullable', Rule::in(self::EVENTS)],
            'category' => ['nullable', Rule::in(self::CATEGORIES)],
            // Exact instants: the page turns the picked local days into UTC bounds.
            'from' => ['nullable', 'date'],
            'to' => ['nullable', 'date'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:10', 'max:100'],
        ]);
    }

    /** The lines the user may read, narrowed to the tab and filters. */
    private function filtered(Request $request, array $filters): Builder
    {
        return $this->visible($request)
            ->when($filters['user_id'] ?? null, fn (Builder $q, $id) => $q->where('causer_id', (int) $id))
            ->when($filters['area'] ?? null, fn (Builder $q, string $area) => $q->whereIn('record_type', self::AREAS[$area]))
            ->when($filters['category'] ?? null, fn (Builder $q, string $category) => $this->inCategory($q, $category))
            ->when($filters['event'] ?? null, fn (Builder $q, string $event) => $q->where('event', $event))
            ->when($filters['from'] ?? null, fn (Builder $q, string $from) => $q->where('created_at', '>=', Carbon::parse($from)->utc()))
            ->when($filters['to'] ?? null, fn (Builder $q, string $to) => $q->where('created_at', '<', Carbon::parse($to)->utc()))
            ->when($filters['search'] ?? null, fn (Builder $q, string $term) => $this->search($q, trim($term)));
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
     * students, exam periods or attendance classes of other campuses through the log, so lines filed under those are
     * kept only when the record itself is visible to them (the models' CampusScope does the check;
     * an attendance class has none, so its campus is checked here).
     */
    private function visible(Request $request): Builder
    {
        $query = ActivityLog::query();

        if ($request->user()->campusIds() !== null) {
            $classes = AttendanceClass::withTrashed()->whereIn('campus_id', $request->user()->campusIds());
            foreach ([Student::withTrashed(), ExamPeriod::query(), $classes] as $scoped) {
                $type = $scoped->getModel()->getMorphClass();
                $query->where(fn (Builder $q) => $q->where('subject_type', '!=', $type)
                    ->orWhereIn('subject_id', $scoped->select($scoped->getModel()->getQualifiedKeyName())));
            }
        }

        return $query;
    }

    /**
     * Keeps the lines of one tab. The tabs read what the log already holds (which fields an edit changed),
     * so they also work for lines written before the tabs existed. One edit that changes the shift and the
     * major shows under both.
     */
    private function inCategory(Builder $query, string $category): void
    {
        if ($field = self::FIELD_CATEGORIES[$category] ?? null) {
            $this->studentFieldChanged($query, $field);

            return;
        }

        match ($category) {
            // A student typed into one class only (class_only) is not registered at the school.
            'enrollment' => $query->where('record_type', 'Student')->whereIn('event', ['created', 'restored'])
                ->whereJsonDoesntContainKey('properties->new->class_only'),
            // A move out keeps the campus until the new one registers the student, so the transfers count too.
            'campus' => $query->where(fn (Builder $q) => $q->where('record_type', 'CampusTransfer')
                ->orWhere(fn (Builder $s) => $this->studentFieldChanged($s, 'campus_id'))),
            // Editing only a semester's date or group is not a status change.
            'status' => $query->where('record_type', 'StudentTermRecord')->whereIn('event', ['created', 'updated'])
                ->whereJsonContainsKey('properties->new->status'),
            'scholarship' => $query->where('record_type', 'StudentScholarship'),
            'deleted' => $query->where('record_type', 'Student')->where('event', 'deleted'),
        };
    }

    private function studentFieldChanged(Builder $query, string $field): void
    {
        $query->where('record_type', 'Student')->where('event', 'updated')->whereJsonContainsKey("properties->new->{$field}");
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
