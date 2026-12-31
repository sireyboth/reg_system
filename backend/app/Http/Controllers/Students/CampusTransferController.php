<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Resources\StudentResource;
use App\Models\ActivityLog;
use App\Models\Attendance\AttendanceClass;
use App\Models\Campus;
use App\Models\CampusTransfer;
use App\Models\Student;
use App\Models\User;
use App\Services\Students\CampusMover;
use App\Services\Students\CampusTransferExporter;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Exists;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Student Management > Campus Transfer: move a student to another campus of the school (moved out, waiting,
 * registered), and the history of every move. The rules are in CampusMover.
 *
 * Routes are guarded by permission:campus-transfers.* in routes/api.php.
 */
class CampusTransferController extends Controller
{
    private const RELATIONS = ['student.major:id,name_en', 'student.batch:id,code,name_en', 'fromCampus', 'toCampus', 'plannedCampus', 'fromShift', 'toShift', 'createdBy:id,name', 'registeredBy:id,name'];

    private const NAMES = [
        'to_campus_id' => 'new campus', 'to_shift_id' => 'new shift', 'to_class_group_id' => 'new group', 'to_status' => 'status',
        'moved_on' => 'move date', 'registered_on' => 'registration date',
    ];

    public function index(Request $request): JsonResponse
    {
        $filters = $this->filters($request);
        $page = $this->filtered($request, $filters)->with(self::RELATIONS)->paginate($filters['per_page'] ?? 20);
        $visible = CampusTransfer::query()->visibleTo($request->user());
        $latest = CampusTransfer::query()->whereIn('student_id', $page->pluck('student_id'))->selectRaw('max(id) as id')->groupBy('student_id')->pluck('id')->flip();

        $own = $request->user()->campusIds();

        return response()->json([
            'data' => $page->getCollection()->map(fn (CampusTransfer $t) => $this->present($t, $request->user(), isset($latest[$t->id])))->all(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'counts' => [
                'total' => (clone $visible)->count(),
                'waiting' => (clone $visible)->waiting()->count(),
                'this_month' => (clone $visible)->whereDate('moved_on', '>=', AttendanceClass::localToday()->startOfMonth()->format('Y-m-d'))->count(),
            ],
            // Every campus, not only the user's own: a student may move out to any of them.
            'campuses' => Campus::query()->where('is_active', true)->orderBy('id')->get()
                ->map(fn (Campus $c) => [...StudentResource::lookup($c), 'own' => $own === null || in_array($c->id, $own, true)])->all(),
        ]);
    }

    /** The list as .xlsx, with the same search and filters as on screen. */
    public function export(Request $request, CampusTransferExporter $exporter): BinaryFileResponse
    {
        $filters = $this->filters($request);
        $query = $this->filtered($request, $filters)->with(self::RELATIONS);

        ActivityLog::record($request->user(), 'CampusTransferExport', null, 'exported', ['new' => [
            'rows' => (clone $query)->count(), 'filters' => array_filter($filters),
        ]]);
        $path = tempnam(sys_get_temp_dir(), 'campus-transfers').'.xlsx';
        $exporter->write($query, $path);

        return response()->download($path, 'campus-transfers-'.now()->format('Y-m-d-His').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /**
     * The picked student for the form: where they are now, whether they can move, the classes they would
     * leave and, once a campus is chosen, the classes they could join there.
     */
    public function student(Request $request, Student $student, CampusMover $mover): JsonResponse
    {
        $data = $request->validate(['to_campus_id' => ['nullable', 'integer', 'exists:campuses,id']]);
        $student->load(['campus', 'shift', 'classGroup', 'major', 'batch']);
        $term = CampusMover::currentTerm($student);
        $leaving = $mover->running()->where('campus_id', $student->campus_id)->whereHas('students', fn ($q) => $q->whereKey($student->id));

        return response()->json(['data' => [
            'id' => $student->id,
            'campus_id' => $student->campus_id,
            'campus' => StudentResource::lookup($student->campus),
            'shift_id' => $student->shift_id,
            'shift' => StudentResource::lookup($student->shift),
            'class_group' => StudentResource::lookup($student->classGroup),
            'year_level' => $student->current_year_level,
            'semester' => $student->current_semester,
            'status' => $term?->status,
            'problem' => $mover->problem($student),
            'leaving' => $this->classes($leaving),
            'joining' => empty($data['to_campus_id']) || ! $term ? [] : $this->joining($mover, $student, (int) $data['to_campus_id'], $term->year_level, $term->semester),
        ]]);
    }

    /** A waiting student for the register form: whether they can register, the semesters, and the classes to join. */
    public function registration(Request $request, int $id, CampusMover $mover): JsonResponse
    {
        $data = $request->validate([
            'to_campus_id' => ['nullable', 'integer', 'exists:campuses,id'],
            'year_level' => ['nullable', 'integer'],
            'semester' => ['nullable', 'integer'],
        ]);
        $transfer = CampusTransfer::query()->visibleTo($request->user())->findOrFail($id);
        $student = CampusMover::studentOf($transfer);

        return response()->json(['data' => [
            'problem' => $mover->registerProblem($transfer, $student),
            'from_shift_id' => $transfer->from_shift_id,
            'semesters' => CampusMover::semestersFrom($transfer),
            'joining' => empty($data['to_campus_id']) || ! $student ? [] : $this->joining($mover, $student, (int) $data['to_campus_id'],
                (int) ($data['year_level'] ?? $transfer->year_level), (int) ($data['semester'] ?? $transfer->semester)),
        ]]);
    }

    /**
     * step = move_out: the student leaves and is waiting. step = complete (default): they are already
     * registered at the new campus, so both steps are done at once.
     */
    public function store(Request $request, CampusMover $mover): JsonResponse
    {
        $moveOut = $request->input('step') === 'move_out';
        $data = $request->validate([
            'step' => ['nullable', Rule::in(['move_out', 'complete'])],
            'student_id' => ['required', 'integer'],
            // Leaving can be to any campus; registering only at the user's own.
            'to_campus_id' => $moveOut ? ['required', 'integer', $this->activeCampus()] : $this->ownCampus($request->user()),
            'moved_on' => ['required', 'date_format:Y-m-d', 'before_or_equal:'.$this->today()],
            'reason' => ['required', 'string', 'max:500'],
            ...($moveOut ? [] : $this->placeRules()),
        ], [
            'to_campus_id.in' => 'Choose one of your own campuses.',
            'moved_on.before_or_equal' => 'The move date cannot be in the future.',
            'reason.required' => 'Write why the student moves.',
        ], self::NAMES);
        $data['reason'] = trim($data['reason']);

        // Through the Student query, so the campus limit (CampusScope) applies.
        $student = Student::query()->findOrFail($data['student_id']);
        $transfer = $moveOut ? $mover->moveOut($student, $data, $request->user()) : $mover->move($student, $data, $request->user());

        return response()->json(['data' => $this->present($transfer->load(self::RELATIONS), $request->user(), true)], 201);
    }

    /** Step 2: register a waiting student, at the campus they said or at another one. */
    public function register(Request $request, int $id, CampusMover $mover): JsonResponse
    {
        $transfer = CampusTransfer::query()->visibleTo($request->user())->findOrFail($id);
        $data = $request->validate([
            'to_campus_id' => $this->ownCampus($request->user()),
            'year_level' => ['required', 'integer'],
            'semester' => ['required', 'integer'],
            'registered_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.$transfer->moved_on->format('Y-m-d'), 'before_or_equal:'.$this->today()],
            ...$this->placeRules(),
        ], [
            'to_campus_id.in' => 'Choose one of your own campuses.',
            'registered_on.after_or_equal' => 'The student cannot register before the day they moved out.',
            'registered_on.before_or_equal' => 'The registration date cannot be in the future.',
        ], self::NAMES);
        $transfer = $mover->register($transfer, $data, $request->user());

        return response()->json(['data' => $this->present($transfer->load(self::RELATIONS), $request->user(), true)]);
    }

    /** Undo a registration made by mistake: the student is waiting again. */
    public function unregister(Request $request, int $id, CampusMover $mover): JsonResponse
    {
        $transfer = CampusTransfer::query()->visibleTo($request->user())->findOrFail($id);
        abort_unless($this->mayUndo($transfer, $request->user()), 403, 'Only staff of the new campus can undo its registration.');
        $transfer = $mover->undoRegistration($transfer, $request->user());

        return response()->json(['data' => $this->present($transfer->load(self::RELATIONS), $request->user(), true)]);
    }

    /** Cancel a waiting move out, or undo a one-step transfer: everything goes back as it was before it. */
    public function destroy(Request $request, int $id, CampusMover $mover): JsonResponse
    {
        $transfer = CampusTransfer::query()->visibleTo($request->user())->findOrFail($id);
        abort_unless($this->mayUndo($transfer, $request->user()), 403, 'You can only put students back in your own campuses.');
        $transfer->isWaiting() ? $mover->cancel($transfer, $request->user()) : $mover->undo($transfer, $request->user());

        return response()->json(null, 204);
    }

    /** Where the student is placed at the new campus. */
    private function placeRules(): array
    {
        return [
            'to_shift_id' => ['required', 'integer', 'exists:shifts,id'],
            'to_class_group_id' => ['nullable', 'integer', 'exists:class_groups,id'],
            'to_status' => ['required', Rule::in(CampusMover::STATUSES)],
            'class_ids' => ['array', 'max:50'],
            'class_ids.*' => ['integer', 'distinct'],
        ];
    }

    /** A campus user can only place students in their own campuses (same rule as StudentRequest). */
    private function ownCampus(User $user): array
    {
        $ids = $user->campusIds();

        return ['required', 'integer', $this->activeCampus(), ...($ids === null ? [] : [Rule::in($ids)])];
    }

    private function activeCampus(): Exists
    {
        return Rule::exists('campuses', 'id')->where('is_active', true);
    }

    private function today(): string
    {
        return AttendanceClass::localToday()->format('Y-m-d');
    }

    /**
     * Each campus takes back its own step: the old campus cancels the move out, the new campus undoes its
     * registration. A one-step transfer changed both, so it needs both.
     */
    private function mayUndo(CampusTransfer $t, User $user): bool
    {
        $old = $user->canAccessCampus($t->from_campus_id);
        $new = $user->canAccessCampus($t->to_campus_id);

        return match (true) {
            $t->isWaiting() => $old,
            $t->planned_campus_id !== null => $new,
            default => $old && $new,
        };
    }

    private function filters(Request $request): array
    {
        return $request->validate([
            'state' => ['nullable', Rule::in(['waiting', 'completed'])],
            'search' => ['nullable', 'string', 'max:100'],
            'from_campus_id' => ['nullable', 'integer'],
            'to_campus_id' => ['nullable', 'integer'],
            'from' => ['nullable', 'date_format:Y-m-d'],
            'to' => ['nullable', 'date_format:Y-m-d'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
    }

    private function filtered(Request $request, array $filters): Builder
    {
        $state = $filters['state'] ?? null;

        return CampusTransfer::query()->visibleTo($request->user())
            // Waiting: who has waited longest comes first. Everything else: newest first.
            ->when($state === 'waiting', fn ($q) => $q->waiting()->orderBy('moved_on')->orderBy('id'), fn ($q) => $q->latest('id'))
            ->when($state === 'completed', fn ($q) => $q->completed())
            ->when($filters['search'] ?? null, fn ($q, $search) => $q->whereHas('student', fn ($s) => $s->filter(['search' => $search])))
            ->when($filters['from_campus_id'] ?? null, fn ($q, $id) => $q->where('from_campus_id', $id))
            ->when($filters['to_campus_id'] ?? null, fn ($q, $id) => $q->where('to_campus_id', $id))
            ->when($filters['from'] ?? null, fn ($q, $date) => $q->whereDate('moved_on', '>=', $date))
            ->when($filters['to'] ?? null, fn ($q, $date) => $q->whereDate('moved_on', '<=', $date));
    }

    /** Only their own major, or a class open to every major, can be the student's class. */
    private function joining(CampusMover $mover, Student $student, int $campusId, int $year, int $semester): array
    {
        return array_values(array_filter($this->classes($mover->classesFor($student, $campusId, $year, $semester)),
            fn ($c) => $c['major_ids'] === [] || in_array((int) $student->major_id, $c['major_ids'], true)));
    }

    /** @return list<array<string, mixed>> */
    private function classes(Builder $query): array
    {
        return $query->with(['shift:id,name_en', 'lecturer:id,name_en'])->orderBy('subject')->get()->map(fn (AttendanceClass $c) => [
            'id' => $c->id, 'subject' => $c->subject, 'shift_id' => $c->shift_id, 'shift' => $c->shift?->name_en,
            'lecturer' => $c->lecturer?->name_en, 'room' => $c->room, 'time' => $c->timeText(), 'major_ids' => $c->majorIds(),
        ])->all();
    }

    private function present(CampusTransfer $t, User $user, bool $isLatest): array
    {
        $s = $t->student;
        $own = $user->campusIds();

        return [
            'id' => $t->id,
            'student' => [
                'id' => $s->id, 'student_code' => $s->student_code, 'name_en' => $s->name_en, 'name_kh' => $s->name_kh,
                'major' => $s->major?->name_en, 'batch' => $s->batch?->code ?: $s->batch?->name_en,
            ],
            'from_campus' => StudentResource::lookup($t->fromCampus),
            'to_campus' => StudentResource::lookup($t->toCampus),
            'from_shift' => $t->fromShift?->name_en,
            'to_shift' => $t->toShift?->name_en,
            'year_level' => $t->year_level,
            'semester' => $t->semester,
            'from_status' => $t->from_status,
            'to_status' => $t->to_status,
            'moved_on' => $t->moved_on->format('Y-m-d'),
            'reason' => $t->reason,
            'created_by' => $t->createdBy?->name,
            'created_at' => $t->created_at?->toIso8601String(),
            'state' => $t->isWaiting() ? 'waiting' : 'completed',
            'days_waiting' => $t->isWaiting() ? (int) CarbonImmutable::parse($t->moved_on->format('Y-m-d'))->diffInDays($this->today()) : null,
            // Empty for a move made in one step.
            'planned_campus' => StudentResource::lookup($t->plannedCampus),
            'registered_on' => $t->registered_on?->format('Y-m-d'),
            'registered_by' => $t->registeredBy?->name,
            'registered_year_level' => $t->registered_year_level,
            'registered_semester' => $t->registered_semester,
            // Any own campus but the one they left: a student may register where they did not say.
            'can_register' => $t->isWaiting() && ($own === null || array_diff($own, [$t->from_campus_id]) !== []),
            'can_undo' => $isLatest && $this->mayUndo($t, $user),
        ];
    }
}
