<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Setup\LookupController;
use App\Http\Resources\AttendanceClassResource;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\Attendance\AttendanceTerm;
use App\Models\Exam\Lecturer;
use App\Models\Student;
use App\Services\Attendance\AbsenceRules;
use App\Services\Attendance\AcademicCalendar;
use App\Services\Attendance\ClassRoster;
use App\Services\Attendance\ClassStudentImporter;
use App\Services\Attendance\ClassWorkbook;
use App\Services\Attendance\EGrade;
use App\Services\Attendance\ScheduleClashes;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Attendance classes: set up by the registrar (create) or by the lecturer who teaches them (storeMine), each with its class list filled from the main
 * list. Lecturers (users linked to a lecturer) see only their own classes (AttendanceClass::visibleTo).
 */
class AttendanceClassController extends Controller
{
    private const RELATIONS = ['campus', 'batch', 'shift', 'major.faculty', 'classGroup', 'lecturer'];

    public function __construct(private AcademicCalendar $calendar) {}

    public function index(Request $request): AnonymousResourceCollection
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
            ->with([...self::RELATIONS, 'todaySession'])
            ->withCount(['students', 'sessions'])
            ->orderBy('start_time')
            ->orderBy('subject')
            ->paginate($filters['per_page'] ?? 20);

        return AttendanceClassResource::collection($classes);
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
            ->with(self::RELATIONS)->withCount('students')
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

    /** What the lecturer's own "New class" form needs: only the lists it shows, and the usual time of each shift. */
    public function classForm(Request $request, LookupController $lookups): JsonResponse
    {
        $this->ownLecturer($request);
        $lists = $lookups->index($request)->getData(true);

        return response()->json(['data' => [
            ...Arr::only($lists, ['campuses', 'batches', 'shifts', 'majors', 'academic_years', 'class_groups', 'max_year_level', 'semesters_per_year']),
            'shift_times' => config('attendance.shift_times'),
            'terms' => $this->calendar->upcoming(),
        ]]);
    }

    /** A lecturer sets up a class they teach. The students come from the main list, as for a class of the office. */
    public function storeMine(Request $request, ClassRoster $roster, ScheduleClashes $clashes): JsonResponse
    {
        $request->merge(['lecturer_id' => $this->ownLecturer($request)->id, 'auto_fill' => true, 'admin_note' => null, ...$this->calendarDates($request)]);

        return $this->store($request, $roster, $clashes);
    }

    /** Lecturers edit the whole form only of a class they set up themselves; otherwise see schedule(). */
    public function updateMine(Request $request, AttendanceClass $class, ClassRoster $roster, ScheduleClashes $clashes): JsonResponse
    {
        $lecturer = $this->ownLecturer($request);
        $this->authorizeClass($request, $class);
        abort_unless($class->addedByLecturer(), 403, "The Registrar's Office set up this class. You can change its days, time and room.");
        // The office's note and its choice of students are not the lecturer's to change.
        $request->merge(['lecturer_id' => $lecturer->id, 'auto_fill' => $class->auto_fill, 'admin_note' => $class->admin_note, ...$this->calendarDates($request, $class)]);

        return $this->update($request, $class, $roster, $clashes);
    }

    /**
     * The office sets the term dates, so whatever a lecturer sends is replaced: by the dates the class already has,
     * or by the calendar for a new class or another year and semester.
     */
    private function calendarDates(Request $request, ?AttendanceClass $class = null): array
    {
        $wanted = $request->validate([
            'year_level' => ['required', 'integer'], 'semester' => ['required', 'integer'], 'batch_id' => ['required', 'integer'],
            'weekdays' => ['required', 'array'], 'calendar_intake' => ['nullable', 'integer'],
        ]);
        [$year, $semester, $batch] = [(int) $wanted['year_level'], (int) $wanted['semester'], (int) $wanted['batch_id']];
        $intake = isset($wanted['calendar_intake']) ? (int) $wanted['calendar_intake'] : null;
        if ($class && $intake === null && [$class->year_level, $class->semester, $class->batch_id] === [$year, $semester, $batch]) {
            return ['academic_year_id' => $class->academic_year_id, ...array_map(fn ($d) => $class->{$d}?->format('Y-m-d'), array_combine(AttendanceTerm::DATES, AttendanceTerm::DATES))];
        }
        if ($intake === null && $this->calendar->batchTerms($batch, $year, $semester, $wanted['weekdays'])->count() > 1) {
            throw ValidationException::withMessages(['calendar_intake' => ['This batch has two intakes. Choose which one the class belongs to.']]);
        }
        $term = $this->calendar->termFor($year, $semester, null, $batch, $wanted['weekdays'], $intake)
            ?? throw ValidationException::withMessages(['semester' => ["The Registrar's Office has not set the dates of Year {$year}, Semester {$semester} yet. Please ask them."]]);

        return ['academic_year_id' => $term->academic_year_id, ...$term->dates()];
    }

    private function ownLecturer(Request $request): Lecturer
    {
        return Lecturer::query()->where('user_id', $request->user()->id)->first() ?? abort(403, 'Only a lecturer can do this.');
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
        if ($clash = $this->clash($request, $class, $clashes)) {
            return $clash;
        }
        $class->attendance_term_id = $this->calendar->termOf($class)?->id;
        $class->save();
        $roster->sync($class);

        return response()->json(['data' => $this->detail($class)]);
    }

    /** What a lecturer may change on their own class: the days, the time and the room. */
    public function schedule(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate([
            'weekdays' => ['required', 'array', 'min:1'],
            'weekdays.*' => ['integer', 'between:1,7', 'distinct'],
            'start_time' => ['required', 'date_format:H:i'],
            'end_time' => ['required', 'date_format:H:i', 'after:start_time'],
            'room' => ['nullable', 'string', 'max:50'],
        ]);
        $data['weekdays'] = AttendanceClass::sortedIds($data['weekdays']);
        $class->update($data);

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

    public function destroy(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        abort_if($class->sessions()->exists(), 422, 'This class already has attendance. It cannot be deleted.');
        $class->delete();

        return response()->json(null, 204);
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
            $students = Student::query()->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])->orderByDesc('id')->limit(1)->get(['id', 'student_code']);
            abort_if($students->isEmpty(), 422, 'No student with this ID.');
        }
        $added = $roster->addByHand($class, $students);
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
     * The class with its list and each student's totals, and its sessions with their counts: the
     * lecturer's attendance record for the term.
     */
    private function detail(AttendanceClass $class): array
    {
        $class->load(self::RELATIONS)->loadCount(['students', 'sessions']);

        // Students who left are listed apart, with the day they left; their marks are kept.
        [$left, $students] = $class->everyStudent()->withTrashed()->with(['major', 'classGroup', 'degreeType'])
            ->orderBy('name_en')
            ->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'class_group_id', 'degree_type_id', 'deleted_at'])
            ->partition(fn ($s) => $s->pivot->left_on !== null);
        $retakes = EGrade::retakeLabels($class, $students);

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
        $counts = fn ($c) => collect(array_keys(config('attendance.statuses')))->mapWithKeys(fn ($s) => [$s => (int) ($c[$s] ?? 0)])->all();

        return [
            ...(new AttendanceClassResource($class))->resolve(),
            'periods_held' => $periodsHeld,
            'left' => $left->map(fn ($s) => ['id' => $s->id, 'student_code' => $s->student_code, 'name_en' => $s->name_en, 'name_kh' => $s->name_kh, 'left_on' => $s->pivot->left_on])->values()->all(),
            'students' => $students->map(function (Student $s) use ($byStudent, $counts, $sessions, $periods, $retakes) {
                $mine = $byStudent[$s->id] ?? collect();
                $totals = $counts($mine->countBy('status'));
                $absences = AbsenceRules::absences($totals);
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
                    'added_by_hand' => (bool) $s->pivot->added_by_hand,
                    'joined_on' => $s->pivot->joined_on,
                    'admin_note' => $s->pivot->admin_note,
                    'remark' => $s->pivot->remark,
                    'removed_from_list' => $s->deleted_at !== null,
                    // One list per session, one mark per period (null = no mark), in the order of `sessions`.
                    'marks' => $sessions->map(fn ($session) => array_map(fn ($p) => $marks[$session->id][$p] ?? null, range(1, $periods)))->all(),
                    'totals' => $totals,
                    'absences' => $absences,
                    'alert' => AbsenceRules::alert($absences),
                    'score' => AbsenceRules::score($totals),
                ];
            })->values()->all(),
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

    private function authorizeClass(Request $request, AttendanceClass $class): void
    {
        abort_unless(AttendanceClass::query()->visibleTo($request->user())->whereKey($class->id)->exists(), 404);
    }

    /** 409 with the clashes, unless the office already saw them and saves anyway (allow_clash). */
    private function clash(Request $request, AttendanceClass $class, ScheduleClashes $clashes): ?JsonResponse
    {
        $found = $request->boolean('allow_clash') ? [] : [
            ...$clashes->of($class),
            ...(! $class->exists && ! $request->user()->hasPermission('attendance.create') ? $clashes->unassignedTwin($class) : []),
        ];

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
