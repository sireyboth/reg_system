<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Http\Resources\AttendanceClassResource;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Student;
use App\Services\Attendance\AbsenceRules;
use App\Services\Attendance\AttendanceSheetExporter;
use App\Services\Attendance\ClassRoster;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Attendance classes: set up by the registrar (create), each with its class list filled from the main
 * list. Lecturers (users linked to a lecturer) see only their own classes (AttendanceClass::visibleTo).
 */
class AttendanceClassController extends Controller
{
    private const RELATIONS = ['campus', 'batch', 'shift', 'major.faculty', 'classGroup', 'lecturer'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
            'lecturer_id' => ['nullable', 'integer'],
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        $classes = AttendanceClass::query()
            ->visibleTo($request->user())
            ->when($filters['campus_id'] ?? null, fn ($q, $v) => $q->where('campus_id', $v))
            ->when($filters['batch_id'] ?? null, fn ($q, $v) => $q->where('batch_id', $v))
            ->when($filters['shift_id'] ?? null, fn ($q, $v) => $q->where('shift_id', $v))
            ->when($filters['lecturer_id'] ?? null, fn ($q, $v) => $q->where('lecturer_id', $v))
            ->when($filters['search'] ?? null, fn ($q, $v) => $q->where(fn ($w) => $w->where('subject', 'like', "%{$v}%")->orWhere('room', 'like', "%{$v}%")))
            ->with(self::RELATIONS)
            ->withCount(['students', 'sessions'])
            ->orderBy('start_time')
            ->orderBy('subject')
            ->paginate($filters['per_page'] ?? 20);

        return AttendanceClassResource::collection($classes);
    }

    public function store(Request $request, ClassRoster $roster): JsonResponse
    {
        $data = $this->validated($request);
        $class = DB::transaction(function () use ($data, $request, $roster) {
            $class = AttendanceClass::create([...$data, 'created_by' => $request->user()->id]);
            $roster->fill($class);

            return $class;
        });

        return response()->json(['data' => $this->detail($class)], 201);
    }

    public function show(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);

        return response()->json(['data' => $this->detail($class)]);
    }

    public function update(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $class->update($this->validated($request));

        return response()->json(['data' => $this->detail($class)]);
    }

    public function destroy(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        abort_if($class->sessions()->exists(), 422, 'This class already has attendance. It cannot be deleted.');
        $class->delete();

        return response()->json(null, 204);
    }

    /** The class's attendance sheet as .xlsx (Excel / Google Sheets). */
    public function export(Request $request, AttendanceClass $class, AttendanceSheetExporter $exporter): BinaryFileResponse
    {
        $this->authorizeClass($request, $class);
        $path = tempnam(sys_get_temp_dir(), 'attendance').'.xlsx';
        $exporter->write($class, $path);
        $name = 'attendance-'.(preg_replace('/[^A-Za-z0-9]+/', '-', $class->subject) ?: 'class').'-'.$class->id.'.xlsx';

        return response()->download($path, $name, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])->deleteFileAfterSend();
    }

    /** Add every Active student of the class from the main list who is not on the list yet. */
    public function fill(Request $request, AttendanceClass $class, ClassRoster $roster): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $added = $roster->fill($class);

        return response()->json(['added' => $added, 'data' => $this->detail($class)]);
    }

    /** Add one student by ID (e.g. a student retaking the subject with this class). */
    public function addStudent(Request $request, AttendanceClass $class): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate(['student_code' => ['required', 'string', 'max:30']]);

        // The newest registration of the ID; the campus limit applies (CampusScope).
        $student = Student::query()->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])->orderByDesc('id')->first();
        abort_unless($student, 422, 'No student with this ID.');
        $class->students()->syncWithoutDetaching([$student->id => ['added_by_hand' => true]]);

        return response()->json(['data' => $this->detail($class)]);
    }

    /** The lecturer's remark for a student on the sheet (e.g. STOPPED). */
    public function remark(Request $request, AttendanceClass $class, int $student): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $data = $request->validate(['remark' => ['nullable', 'string', 'max:100']]);
        abort_unless($class->students()->withTrashed()->whereKey($student)->exists(), 422, 'This student is not on the class list.');
        $class->students()->updateExistingPivot($student, ['remark' => $data['remark'] ?? null]);

        return response()->json(['data' => $this->detail($class)]);
    }

    public function removeStudent(Request $request, AttendanceClass $class, int $student): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $class->students()->detach($student);

        return response()->json(['data' => $this->detail($class)]);
    }

    /**
     * The class with its list and each student's totals, and its sessions with their counts: the
     * lecturer's attendance record for the term.
     */
    private function detail(AttendanceClass $class): array
    {
        $class->load(self::RELATIONS)->loadCount(['students', 'sessions']);

        $students = $class->students()->withTrashed()->with(['major', 'classGroup', 'degreeType'])
            ->orderBy('name_en')
            ->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'class_group_id', 'degree_type_id', 'deleted_at']);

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
            'students' => $students->map(function (Student $s) use ($byStudent, $counts, $sessions, $periods, $periodsHeld) {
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
                    'degree' => $s->degreeType?->code,
                    'class_group' => $s->classGroup?->code ?: $s->classGroup?->name_en,
                    'added_by_hand' => (bool) $s->pivot->added_by_hand,
                    'remark' => $s->pivot->remark,
                    'removed_from_list' => $s->deleted_at !== null,
                    // One list per session, one mark per period (null = no mark), in the order of `sessions`.
                    'marks' => $sessions->map(fn ($session) => array_map(fn ($p) => $marks[$session->id][$p] ?? null, range(1, $periods)))->all(),
                    'totals' => $totals,
                    'absences' => $absences,
                    'alert' => AbsenceRules::alert($absences),
                    'score' => AbsenceRules::score($totals, $periodsHeld),
                ];
            })->values()->all(),
            'sessions' => $sessions->values()->map(fn ($s, $i) => [
                'id' => $s->id,
                'date' => $s->date,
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

    private function validated(Request $request): array
    {
        $campusIds = $request->user()->campusIds();
        $data = $request->validate([
            'campus_id' => ['required', 'integer', Rule::exists('campuses', 'id'), ...($campusIds !== null ? [Rule::in($campusIds)] : [])],
            'academic_year_id' => ['nullable', 'integer', Rule::exists('academic_years', 'id')],
            'batch_id' => ['required', 'integer', Rule::exists('batches', 'id')],
            'shift_id' => ['required', 'integer', Rule::exists('shifts', 'id')],
            'major_id' => ['nullable', 'integer', Rule::exists('majors', 'id')],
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
        $data['periods_per_meeting'] ??= 1;

        return $data;
    }
}
