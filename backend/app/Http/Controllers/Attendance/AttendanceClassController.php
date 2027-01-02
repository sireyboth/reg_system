<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Http\Resources\AttendanceClassResource;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\CampusTransfer;
use App\Models\Scopes\CampusScope;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\AbsenceRules;
use App\Services\Attendance\AcademicCalendar;
use App\Services\Attendance\ClassRoster;
use App\Services\Attendance\ClassStudentImporter;
use App\Services\Attendance\ClassWorkbook;
use App\Services\Attendance\EGrade;
use App\Services\Attendance\ManualUnlocks;
use App\Services\Attendance\LecturerSheetImporter;
use App\Services\Attendance\OldCampusAttendance;
use App\Services\Attendance\ScheduleClashes;
use App\Services\Attendance\UnpaidStudents;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Attendance classes: set up by the registrar only, each with its class list filled from the main
 * list. Lecturers (users linked to a lecturer) see only their own classes (AttendanceClass::visibleTo).
 */
class AttendanceClassController extends Controller
{
    private const RELATIONS = ['campus', 'batch', 'shift', 'major.faculty', 'classGroup', 'lecturer'];

    public function __construct(private AcademicCalendar $calendar) {}

    public function index(Request $request): AnonymousResourceCollection
    {
        [$classes, $perPage] = $this->filtered($request);

        return AttendanceClassResource::collection($classes->with('todaySession')->orderBy('start_time')->orderBy('subject')->paginate($perPage));
    }

    /** Deleted classes of the office's campuses, the last deleted first. */
    public function deleted(Request $request): AnonymousResourceCollection
    {
        [$classes, $perPage] = $this->filtered($request);
        $page = $classes->onlyTrashed()->orderByDesc('deleted_at')->orderByDesc('id')->paginate($perPage);
        $names = User::query()->whereIn('id', $page->pluck('deleted_by')->filter()->unique())->pluck('name', 'id');

        return AttendanceClassResource::collection($page->through(fn ($c) => $c->setAttribute('deleted_by_name', $names[$c->deleted_by] ?? null)));
    }

    /** @return array{0: Builder<AttendanceClass>, 1: int} the classes this user may see, narrowed to the filters, and the page size */
    private function filtered(Request $request): array
    {
        $filters = $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
            'lecturer_id' => ['nullable', 'integer'],
            'today' => ['nullable', 'boolean'],
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        $classes = AttendanceClass::query()
            ->visibleTo($request->user())
            ->when($filters['today'] ?? null, fn ($q) => $q->meetingToday())
            ->when($filters['campus_id'] ?? null, fn ($q, $v) => $q->where('campus_id', $v))
            ->when($filters['batch_id'] ?? null, fn ($q, $v) => $q->where('batch_id', $v))
            ->when($filters['shift_id'] ?? null, fn ($q, $v) => $q->where('shift_id', $v))
            ->when($filters['lecturer_id'] ?? null, fn ($q, $v) => $q->where('lecturer_id', $v))
            ->when($filters['search'] ?? null, fn ($q, $v) => $q->where(fn ($w) => $w->where('subject', 'like', "%{$v}%")->orWhere('room', 'like', "%{$v}%")))
            ->with(self::RELATIONS)
            ->withCount(['students', 'sessions']);

        return [$classes, (int) ($filters['per_page'] ?? 20)];
    }

    /** Totals at the top of the Attendance page, over the classes this user may see. */
    public function summary(Request $request): JsonResponse
    {
        $classes = fn () => AttendanceClass::query()->visibleTo($request->user());
        $open = fn () => AttendanceSession::query()
            ->whereIn('attendance_class_id', $classes()->select('id'))
            ->whereNotNull('opened_at')
            ->whereNull('closed_at');
        $today = AttendanceClass::localToday()->format('Y-m-d');

        return response()->json(['data' => [
            'date' => $today,
            'classes' => $classes()->count(),
            // Each student once, however many subjects they take.
            'students' => DB::table('attendance_class_students')
                ->join('students', 'students.id', '=', 'attendance_class_students.student_id')
                ->whereNull('students.deleted_at')
                ->whereNull('left_on')
                ->whereIn('attendance_class_id', $classes()->select('id'))
                ->distinct()
                ->count('student_id'),
            'today' => $classes()->meetingToday()->count(),
            'open_today' => $open()->where('date', $today)->count(),
            // Forgotten sessions: until they are closed, students who did not scan have no U mark.
            'open_earlier' => $open()->where('date', '<', $today)->count(),
        ]]);
    }

    /** The timetable for the office: every class whose term is not over, with its clashes. */
    public function timetable(Request $request, ScheduleClashes $clashes): JsonResponse
    {
        $today = AttendanceClass::localToday()->format('Y-m-d');
        $classes = AttendanceClass::query()->visibleTo($request->user())
            ->where(fn ($q) => $q->whereDate('ends_on', '>=', $today)->orWhereDate('makeup_ends_on', '>=', $today))
            ->with(self::RELATIONS)->withCount(['students', 'sessions'])
            ->orderBy('start_time')->orderBy('subject')->get();
        $found = $clashes->among($classes);

        return response()->json(['data' => $classes->map(fn ($c) => [...(new AttendanceClassResource($c))->resolve(), 'clashes' => $found[$c->id]])->all()]);
    }

    /** Give the class to a lecturer, or to nobody. */
    public function assignLecturer(Request $request, AttendanceClass $class, ScheduleClashes $clashes): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate(['lecturer_id' => ['present', 'nullable', 'integer', Rule::exists('lecturers', 'id')]]);
        $class->fill($data);
        if ($data['lecturer_id'] && $clash = $this->clash($request, $class, $clashes)) {
            return $clash;
        }
        $class->save();

        return response()->json(['data' => $this->detail($class)]);
    }

    public function store(Request $request, ClassRoster $roster, ScheduleClashes $clashes): JsonResponse
    {
        $data = $this->validated($request);
        $this->requireOneDayAWeek(new AttendanceClass($data));
        if ($clash = $this->clash($request, new AttendanceClass($data), $clashes)) {
            return $clash;
        }
        $class = DB::transaction(function () use ($data, $request, $roster) {
            $class = new AttendanceClass([...$data, 'created_by' => $request->user()->id]);
            $class->attendance_term_id = $this->calendar->termOf($class)?->id;
            $class->save();
            $roster->sync($class);

            return $class;
        });

        return response()->json(['data' => $this->detail($class)], 201);
    }

    public function show(Request $request, AttendanceClass $class, ClassRoster $roster): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $roster->sync($class); // changes of shift, major or status in the main list show up here by themselves

        return response()->json(['data' => $this->detail($class)]);
    }

    public function update(Request $request, AttendanceClass $class, ClassRoster $roster, ScheduleClashes $clashes): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $class->fill($this->validated($request));
        $this->requireOneDayAWeek($class);
        if ($clash = $this->clash($request, $class, $clashes)) {
            return $clash;
        }
        $class->attendance_term_id = $this->calendar->termOf($class)?->id;
        $class->save();
        $roster->sync($class);

        return response()->json(['data' => $this->detail($class)]);
    }

    /** Lets the lecturer mark a day they did not open for scanning, with the reason they gave. */
    public function unlock(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate([
            'date' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.$class->starts_on->format('Y-m-d'), 'before_or_equal:'.AttendanceClass::localToday()->format('Y-m-d')],
            'reason' => ['required', 'string', 'max:255'],
        ]);
        ManualUnlocks::allow($class, $data['date'], $data['reason'], $request->user()->id);

        return response()->json(['data' => $this->detail($class)]);
    }

    public function removeUnlock(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        ManualUnlocks::remove($class, $request->validate(['date' => ['required', 'date_format:Y-m-d']])['date']);

        return response()->json(['data' => $this->detail($class)]);
    }

    /** A note from the office about one student, shown to the lecturer. */
    public function studentNote(Request $request, AttendanceClass $class, int $student): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate(['admin_note' => ['nullable', 'string', 'max:255']]);
        abort_unless($class->students()->whereKey($student)->exists(), 422, 'This student is not on the class list.');
        $class->students()->updateExistingPivot($student, ['admin_note' => $data['admin_note'] ?? null]);

        return response()->json(['data' => $this->detail($class)]);
    }

    /** Disable or enable: nothing is removed, the class only stops taking attendance and leaves the lecturer's list. */
    public function setDisabled(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $disabled = $request->validate(['disabled' => ['required', 'boolean']])['disabled'];
        $class->update(['disabled_at' => $disabled ? now() : null]);

        return response()->json(['message' => $disabled ? 'Class disabled.' : 'Class enabled.']);
    }

    /** Soft delete: the class is hidden, and its list, attendance and scores stay in the database. */
    public function destroy(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        DB::transaction(function () use ($request, $class) {
            $class->forceFill(['deleted_by' => $request->user()->id])->save();
            $class->delete();
        });

        return response()->json(null, 204);
    }

    /**
     * Bring a deleted class back with its list, attendance and scores. The office is warned first (409) when
     * the same class was made again in the meantime: two of them would both count on the report cards.
     */
    public function restore(Request $request, int $class, ClassRoster $roster, ScheduleClashes $clashes): JsonResponse
    {
        return DB::transaction(function () use ($request, $class, $roster, $clashes) {
            // Locked: two people restoring at once write one log line.
            $deleted = AttendanceClass::onlyTrashed()->visibleTo($request->user())->lockForUpdate()->findOrFail($class);
            $found = $request->boolean('allow_clash') ? [] : [...$clashes->madeAgain($deleted), ...$clashes->of($deleted)];
            if ($found) {
                // One line per class: "made again" already says what its lecturer and room would.
                $found = collect($found)->unique('class_id')->values()->all();

                return response()->json(['message' => implode(' ', array_column($found, 'message')), 'clashes' => $found], 409);
            }

            // Who deleted it stays in the Audit Log: the class logs its own delete and restore (RecordsActivity).
            $deleted->forceFill(['deleted_by' => null])->restore();
            $roster->sync($deleted); // students may have changed shift or campus while it was deleted

            return response()->json(['message' => 'Class restored.']);
        });
    }

    /** The class's attendance sheet and E-Grade, two sheets of one .xlsx (Excel / Google Sheets). */
    public function export(Request $request, AttendanceClass $class, ClassWorkbook $workbook): BinaryFileResponse
    {
        $this->authorizeClass($request, $class);
        $path = tempnam(sys_get_temp_dir(), 'attendance').'.xlsx';
        $workbook->write($class, $path);
        $name = 'attendance-e-grade-'.(preg_replace('/[^A-Za-z0-9]+/', '-', $class->subject) ?: 'class').'-'.$class->id.'.xlsx';

        return response()->download($path, $name, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])->deleteFileAfterSend();
    }

    /** One lecturer's own attendance workbook. The screen sends many files one by one: no request becomes too long. */
    public function importSheet(Request $request, LecturerSheetImporter $importer): JsonResponse
    {
        $request->validate(['file' => ['required', 'file', 'max:10240', 'mimes:xlsx'], 'dry_run' => ['required', 'boolean']]);
        $file = $request->file('file');

        return response()->json($importer->import($file->getRealPath(), $request->user(), $request->boolean('dry_run'), $file->getClientOriginalName()));
    }

    /** Bring the list up to date with the main list now (it also happens whenever the class is opened). */
    public function fill(Request $request, AttendanceClass $class, ClassRoster $roster): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $changes = $roster->sync($class);

        return response()->json([...$changes, 'data' => $this->detail($class)]);
    }

    /** Add students: ticked in the student list (student_ids), or one typed ID (student_code). */
    public function addStudents(Request $request, AttendanceClass $class, ClassRoster $roster): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate([
            'student_code' => ['required_without:student_ids', 'string', 'max:30'],
            'student_ids' => ['required_without:student_code', 'array', 'min:1', 'max:500'],
            'student_ids.*' => ['integer', 'distinct'],
        ]);

        // The campus limit of the signed-in user applies to both (CampusScope).
        if (isset($data['student_ids'])) {
            $students = Student::query()->whereIn('id', $data['student_ids'])->get(['id', 'student_code']);
            abort_unless($students->count() === count($data['student_ids']), 422, 'Some of these students are no longer in the student list. Search again.');
        } else {
            // The newest registration of the ID.
            $students = Student::query()->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])->orderByDesc('id')->limit(1)->get(['id', 'student_code']);
            abort_if($students->isEmpty(), 422, 'No student with this ID.');
        }
        $added = $roster->addByHand($class, $students);
        abort_if($added === 0, 422, 'Already on the class list.');

        return response()->json(['added' => $added, 'data' => $this->detail($class)]);
    }

    /**
     * A student who is not in the main list (very old batches): the office types them in. The record is used by
     * attendance only and takes the campus, batch and shift of the class, so no report or student total changes.
     */
    public function addUnlisted(Request $request, AttendanceClass $class, ClassRoster $roster): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'name_en' => ['required', 'string', 'max:100'],
            'name_kh' => ['nullable', 'string', 'max:100'],
            'gender' => ['required', Rule::in(['M', 'F'])],
            // Only needed for a class that takes every major.
            'major_id' => [$class->majorIds() ? 'nullable' : 'required', 'integer', 'exists:majors,id'],
        ]);
        $code = trim($data['student_code']);

        $added = DB::transaction(function () use ($class, $roster, $data, $code) {
            $same = Student::query()->withTrashed()->withoutGlobalScopes()->whereRaw('lower(student_code) = ?', [mb_strtolower($code)])
                ->lockForUpdate()->get();
            if ($real = $same->firstWhere('class_only', false)) {
                throw ValidationException::withMessages(['student_code' => $real->trashed()
                    ? 'This ID belongs to a deleted student in the main list. Restore that record first.'
                    : 'This ID is already in the main list. Add the student from "Student list".']);
            }
            // Typed in before for another class: the same record, so one person stays one student.
            $student = $same->first();
            if (! $student) {
                $student = new Student([
                    'student_code' => $code,
                    'name_en' => trim($data['name_en']),
                    'name_kh' => trim($data['name_kh'] ?? '') ?: trim($data['name_en']),
                    'gender' => $data['gender'],
                    'campus_id' => $class->campus_id,
                    'batch_id' => $class->batch_id,
                    'shift_id' => $class->shift_id,
                    'major_id' => $data['major_id'] ?? $class->majorIds()[0],
                ]);
                $student->forceFill(['class_only' => true])->save();
            }

            if ($class->students()->whereKey($student->id)->exists()) {
                return 0;
            }

            return $roster->addByHand($class, collect([$student]));
        });
        abort_if($added === 0, 422, 'Already on the class list.');

        return response()->json(['added' => $added, 'data' => $this->detail($class)]);
    }

    /** Add the students of an Excel list (their IDs). dry_run only shows what would happen. */
    public function importStudents(Request $request, AttendanceClass $class, ClassStudentImporter $importer): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $request->validate(['file' => ['required', 'file', 'max:5120', 'mimes:xlsx,csv,txt'], 'dry_run' => ['sometimes', 'boolean']]);
        $file = $request->file('file');
        $report = $importer->import($class, $file->getRealPath(), $file->getClientOriginalExtension(), $request->boolean('dry_run'));

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /** The main student list, to pick students for this class. `listed`: already on the class list. */
    public function candidates(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            ...array_fill_keys(['campus_id', 'batch_id', 'shift_id', 'major_id', 'year_level', 'semester'], ['nullable', 'integer']),
            'active' => ['nullable', 'boolean'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
        $page = Student::query()
            ->filter([...$filters, 'term_status' => ($filters['active'] ?? false) ? 'active_group' : null])
            ->with(['major:id,code,name_en', 'batch:id,code,name_en', 'shift:id,code,name_en', 'campus:id,code,name_en'])
            ->orderBy('name_en')->orderBy('id')
            ->paginate($filters['per_page'] ?? 50, ['id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'batch_id', 'shift_id', 'campus_id', 'current_year_level', 'current_semester']);

        // By ID, not by registration: the same person must not be listed twice.
        $listed = $class->students()->withTrashed()->pluck('student_code')->mapWithKeys(fn ($c) => [mb_strtolower($c) => true]);
        $label = fn ($m) => $m?->code ?: $m?->name_en;

        return response()->json([
            'data' => $page->getCollection()->map(fn (Student $s) => [
                'id' => $s->id, 'student_code' => $s->student_code, 'name_en' => $s->name_en, 'name_kh' => $s->name_kh, 'gender' => $s->gender,
                'major' => $label($s->major), 'batch' => $label($s->batch), 'shift' => $s->shift?->name_en, 'campus' => $s->campus?->name_en,
                'year_level' => $s->current_year_level, 'semester' => $s->current_semester,
                'listed' => isset($listed[mb_strtolower($s->student_code)]),
            ])->all(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
        ]);
    }

    /** The lecturer's remark for a student on the sheet (e.g. STOPPED). */
    public function remark(Request $request, AttendanceClass $class, int $student): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate(['remark' => ['nullable', 'string', 'max:100']]);
        abort_unless($class->students()->whereKey($student)->exists(), 422, 'This student is not on the class list.');
        abort_if(! $request->user()->hasPermission('attendance.create') && isset(UnpaidStudents::among([$student])[$student]), 403, "This student has to see the Registrar's Office first.");
        $class->students()->updateExistingPivot($student, ['remark' => $data['remark'] ?? null]);

        return response()->json(['data' => $this->detail($class)]);
    }

    public function removeStudent(Request $request, AttendanceClass $class, int $student): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $class->students()->updateExistingPivot($student, [
            'left_on' => AttendanceClass::localToday()->format('Y-m-d'), 'removed_by_hand' => true, 'added_by_hand' => false,
        ]);

        return response()->json(['data' => $this->detail($class)]);
    }

    /**
     * Students of the class who came from another campus this semester, with their attendance there.
     * `counted`: absences of this subject, which are added to the student's absences here. A lecturer sees only
     * their own subject, the office every subject.
     *
     * @param  list<int>  $studentIds
     * @param  array<int, list<array<string, mixed>>>  $before  OldCampusAttendance::ofTerm
     * @return array<int, array{campus: ?string, moved_on: string, attendance: list<array<string, mixed>>}> by student id
     */
    private function movedFrom(AttendanceClass $class, array $studentIds, array $before, bool $office): array
    {
        $transfers = CampusTransfer::query()->completed()->with('fromCampus:id,name_en')->whereIn('student_id', $studentIds)
            ->where('to_campus_id', $class->campus_id)->where('registered_year_level', $class->year_level)->where('registered_semester', $class->semester)
            ->orderBy('id')->get()->keyBy('student_id');
        return $transfers->map(fn (CampusTransfer $t) => [
            'campus' => $t->fromCampus?->name_en,
            'moved_on' => $t->moved_on->format('Y-m-d'),
            'attendance' => collect($before[$t->student_id] ?? [])
                ->map(fn ($a) => [...$a, 'counted' => OldCampusAttendance::sameSubject($a['subject'], $class->subject)])
                ->filter(fn ($a) => $office || $a['counted'])->values()->all(),
        ])->all();
    }

    /**
     * The class with its list and each student's totals, and its sessions with their counts: the
     * lecturer's attendance record for the term.
     */
    private function detail(AttendanceClass $class): array
    {
        $class->load(self::RELATIONS)->loadCount(['students', 'sessions']);

        // Students who left are listed apart, with the day they left; their marks are kept. Without the campus
        // limit: who may see the class sees its whole list, also a student who is at another campus now.
        [$left, $students] = $class->everyStudent()->withoutGlobalScope(CampusScope::class)->withTrashed()->with(['major', 'classGroup', 'degreeType'])
            ->orderBy('name_en')
            ->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'class_group_id', 'degree_type_id', 'parent_telegram', 'deleted_at'])
            ->partition(fn ($s) => $s->pivot->left_on !== null);
        $retakes = EGrade::retakeLabels($class, $students);

        $unpaid = UnpaidStudents::among($students->pluck('id')->all());
        $office = request()->user()->hasPermission('attendance.create');
        $oldCampus = OldCampusAttendance::ofTerm($students->pluck('id')->all(), (int) $class->year_level, (int) $class->semester);
        $movedFrom = $this->movedFrom($class, $students->pluck('id')->all(), $oldCampus, $office);

        // Oldest first, like the columns of the registrar's sheet.
        $sessions = $class->sessions()->orderBy('date')->get();
        $periods = max(1, (int) $class->periods_per_meeting);
        $periodsHeld = $sessions->count() * $periods;

        // One query: every mark of the class.
        $records = AttendanceRecord::query()
            ->whereIn('attendance_session_id', $sessions->pluck('id')->all() ?: [0])
            ->get(['attendance_session_id', 'student_id', 'period', 'status']);
        $bySession = $records->groupBy('attendance_session_id')->map(fn ($r) => $r->countBy('status'));
        $byStudent = $records->groupBy('student_id');
        // Unpaid students who scanned: for the office only.
        $blocked = $office
            ? DB::table('attendance_blocked_scans')->whereIn('attendance_session_id', $sessions->pluck('id')->all() ?: [0])->get(['attendance_session_id', 'student_id', 'period'])->groupBy('student_id')
            : collect();
        $counts = fn ($c) => collect(array_keys(config('attendance.statuses')))->mapWithKeys(fn ($s) => [$s => (int) ($c[$s] ?? 0)])->all();

        return [
            ...(new AttendanceClassResource($class))->resolve(),
            'periods_held' => $periodsHeld,
            'unlocks' => ManualUnlocks::of($class),
            'left' => $left->map(fn ($s) => ['id' => $s->id, 'student_code' => $s->student_code, 'name_en' => $s->name_en, 'name_kh' => $s->name_kh, 'left_on' => $s->pivot->left_on])->values()->all(),
            'students' => $students->map(function (Student $s) use ($byStudent, $counts, $sessions, $periods, $retakes, $unpaid, $office, $blocked, $movedFrom, $oldCampus, $class) {
                $mine = $byStudent[$s->id] ?? collect();
                $totals = $counts($mine->countBy('status'));
                $before = OldCampusAttendance::absences($oldCampus[$s->id] ?? [], $class->subject);
                $absences = AbsenceRules::absences($totals) + $before;
                $marks = $mine->groupBy('attendance_session_id')->map(fn ($r) => $r->pluck('status', 'period'));

                return [
                    'id' => $s->id,
                    'student_code' => $s->student_code,
                    'name_en' => $s->name_en,
                    'name_kh' => $s->name_kh,
                    'gender' => $s->gender,
                    'major' => $s->major?->code ?: $s->major?->name_en,
                    'degree' => $retakes[$s->id] ?? EGrade::degree($s->degreeType?->code),
                    'class_group' => $s->classGroup?->code ?: $s->classGroup?->name_en,
                    'see_office' => isset($unpaid[$s->id]),
                    // "session id-period" of each blocked scan.
                    ...($office ? ['parent_telegram' => $s->parent_telegram] : []),
                    ...($office ? ['blocked' => ($blocked[$s->id] ?? collect())->map(fn ($b) => "{$b->attendance_session_id}-{$b->period}")->values()->all()] : []),
                    'added_by_hand' => (bool) $s->pivot->added_by_hand,
                    'joined_on' => $s->pivot->joined_on,
                    'admin_note' => $s->pivot->admin_note,
                    'moved_from' => $movedFrom[$s->id] ?? null,
                    'remark' => $s->pivot->remark,
                    'removed_from_list' => $s->deleted_at !== null,
                    // One list per session, one mark per period (null = no mark), in the order of `sessions`.
                    'marks' => $sessions->map(fn ($session) => array_map(fn ($p) => $marks[$session->id][$p] ?? null, range(1, $periods)))->all(),
                    'totals' => $totals,
                    'absences' => $absences,
                    'absences_before' => $before,
                    'alert' => AbsenceRules::alert($absences),
                    'score' => AbsenceRules::score($totals),
                ];
            })->values()->all(),
            'sessions_max' => (int) config('attendance.sessions_per_semester'),
            'sessions' => $sessions->values()->map(fn ($s, $i) => [
                'id' => $s->id,
                'date' => $s->date,
                'kind' => $s->kind,
                'kind_note' => $s->kind_note,
                'week' => $this->week($class, $i),
                'starts_at' => $s->starts_at->toIso8601String(),
                'is_open' => $s->isOpen(),
                'closed_at' => $s->closed_at?->toIso8601String(),
                'totals' => $counts($bySession[$s->id] ?? []),
            ])->values()->all(),
        ];
    }

    /**
     * Teaching week of the i-th meeting (0-based), as the registrar's sheet counts it: meetings fill the
     * weeks in order, so a holiday week is skipped rather than left blank (AttendanceSheetExporter does the same).
     */
    private function week(AttendanceClass $class, int $index): int
    {
        return intdiv($index, max(1, count((array) $class->weekdays))) + 1;
    }

    /** Older classes that meet more often can still be edited, as long as their days are left as they are. */
    private function requireOneDayAWeek(AttendanceClass $class): void
    {
        if ($class->exists && ! $class->isDirty(['weekdays', 'periods_per_meeting'])) {
            return;
        }
        if (count((array) $class->weekdays) > (int) config('attendance.days_per_week')) {
            throw ValidationException::withMessages(['weekdays' => ['A class meets on one day a week. Choose one day.']]);
        }
        // Only a full-access Administrator may give a class more sessions a day. Anyone else from the office
        // can still edit such a class while its number of sessions is left as it is.
        if ($class->periods_per_meeting > (int) config('attendance.periods_per_meeting')
            && $class->isDirty('periods_per_meeting') && ! request()->user()->isSuperAdmin()) {
            throw ValidationException::withMessages(['periods_per_meeting' => ['A class has '.config('attendance.periods_per_meeting').' sessions a week. Only an Administrator can add more.']]);
        }
    }

    private function authorizeClass(Request $request, AttendanceClass $class): void
    {
        abort_unless(AttendanceClass::query()->visibleTo($request->user())->whereKey($class->id)->exists(), 404);
    }

    /** 409 with the clashes, unless the office already saw them and saves anyway (allow_clash). */
    private function clash(Request $request, AttendanceClass $class, ScheduleClashes $clashes): ?JsonResponse
    {
        $found = $request->boolean('allow_clash') ? [] : $clashes->of($class);

        return $found ? response()->json(['message' => implode(' ', array_column($found, 'message')), 'clashes' => $found], 409) : null;
    }

    private function validated(Request $request): array
    {
        $campusIds = $request->user()->campusIds();
        $data = $request->validate([
            'campus_id' => ['required', 'integer', Rule::exists('campuses', 'id'), ...($campusIds !== null ? [Rule::in($campusIds)] : [])],
            'academic_year_id' => ['nullable', 'integer', Rule::exists('academic_years', 'id')],
            'batch_id' => ['required', 'integer', Rule::exists('batches', 'id')],
            'shift_id' => ['required', 'integer', Rule::exists('shifts', 'id')],
            'major_ids' => ['nullable', 'array'],
            'major_ids.*' => ['integer', 'distinct', Rule::exists('majors', 'id')],
            'admin_note' => ['nullable', 'string', 'max:2000'],
            'auto_fill' => ['sometimes', 'boolean'],
            'class_group_id' => ['nullable', 'integer', Rule::exists('class_groups', 'id')],
            'year_level' => ['required', 'integer', 'between:1,'.config('students.max_year_level')],
            'semester' => ['required', 'integer', 'between:1,'.config('students.semesters_per_year')],
            'subject' => ['required', 'string', 'max:200'],
            'lecturer_id' => ['nullable', 'integer', Rule::exists('lecturers', 'id')],
            'room' => ['nullable', 'string', 'max:50'],
            'weekdays' => ['required', 'array', 'min:1'],
            'weekdays.*' => ['integer', 'between:1,7', 'distinct'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
            'late_after_minutes' => ['nullable', 'integer', 'between:0,240'],
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:starts_on'],
            'periods_per_meeting' => ['nullable', 'integer', 'between:1,4'],
            'makeup_starts_on' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:ends_on'],
            'makeup_ends_on' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:makeup_starts_on', 'required_with:makeup_starts_on'],
        ]);
        $data['weekdays'] = array_values(array_unique(array_map('intval', $data['weekdays'])));
        sort($data['weekdays']);
        $data['late_after_minutes'] ??= (int) config('attendance.late_after_minutes');
        $data['periods_per_meeting'] ??= (int) config('attendance.periods_per_meeting');
        $data = [...$data, ...AttendanceClass::majorColumns($data['major_ids'] ?? [])];

        return $data;
    }
}
