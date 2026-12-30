<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Http\Resources\AttendanceClassResource;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceRescan;
use App\Models\Attendance\AttendanceScanBlock;
use App\Models\Attendance\AttendanceSession;
use App\Services\Attendance\AttendanceQr;
use App\Services\Attendance\AttendanceSessions;
use App\Services\Attendance\ClassRoster;
use App\Services\Attendance\ManualUnlocks;
use App\Services\Attendance\SessionClock;
use App\Services\Attendance\UnpaidStudents;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * A class meeting: the lecturer opens today's session, shows its changing QR code, watches the scans
 * come in, corrects marks and closes it (every period without a mark becomes Unexcused, U).
 */
class AttendanceSessionController extends Controller
{
    public function __construct(private SessionClock $clock) {}

    public function open(Request $request, AttendanceClass $class, AttendanceSessions $sessions, ClassRoster $roster): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $this->requireEnabled($class);
        $day = $this->day($request, $class, AttendanceClass::localToday()->format('Y-m-d'), qr: true);
        $roster->sync($class);

        return response()->json(['data' => $this->detail($sessions->openToday($class, $request->user(), $day))]);
    }

    /** A class day whose QR code was forgotten: marked by hand, from anywhere, later. */
    public function addByHand(Request $request, AttendanceClass $class, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $this->requireEnabled($class);
        $date = $this->date($request, $class);
        $this->requireUnlocked($request, $class, $class->sessions()->where('date', $date)->first(), $date);

        return response()->json(['data' => $this->detail($sessions->addByHand($class, $date, $request->user(), $this->day($request, $class, $date)))]);
    }

    /** The lecturer corrects the date of a class day, or marks it as make-up / substitute. */
    public function changeDay(Request $request, AttendanceSession $session, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeSession($request, $session);
        $class = $session->attendanceClass;
        $date = $this->date($request, $class);
        abort_if($session->isOpen() && $date !== $session->date, 422, 'Close the session first: students can still scan.');
        $this->requireUnlocked($request, $class, $session, $session->date);
        if ($date !== $session->date) {
            $this->requireUnlocked($request, $class, null, $date);
        }
        $sessions->changeDay($session, $date, $this->day($request, $class, $date, $session));

        return response()->json(['data' => $this->detail($session->refresh())]);
    }

    private function date(Request $request, AttendanceClass $class): string
    {
        return $request->validate(['date' => ['required', 'date_format:Y-m-d',
            'after_or_equal:'.$class->starts_on->format('Y-m-d'), 'before_or_equal:'.AttendanceClass::localToday()->format('Y-m-d')]],
            ['date.after_or_equal' => 'This day is before the term starts.', 'date.before_or_equal' => 'This day has not come yet.'])['date'];
    }

    /**
     * What kind of day it is. A date outside the schedule, or a QR code shown outside the class time, needs the kind
     * and the reason (both printed on the sheets). A day that was already answered is not asked again, unless it is
     * the one being changed.
     *
     * @return array{kind: ?string, kind_note: ?string}
     */
    private function day(Request $request, AttendanceClass $class, string $date, ?AttendanceSession $changing = null, bool $qr = false): array
    {
        $data = $request->validate([
            'kind' => ['nullable', Rule::in(array_keys(config('attendance.day_kinds')))],
            'kind_note' => ['nullable', 'string', 'max:150'],
        ]);
        $existing = $changing ? null : $class->sessions()->where('date', $date)->first();
        // Opened before (the QR code was shown), or saved by hand and not being opened now.
        $answered = $existing && (! $qr || $existing->opened_at !== null);
        $kind = $data['kind'] ?? ($class->inMakeupWeeks($date) ? 'makeup' : null);
        $offDate = ! $class->meetsOn($date);
        $offTime = $qr && ! $class->onTime();

        if (! $answered && ($offDate || $offTime)) {
            $what = $offDate ? 'date' : 'time';
            if ($kind === null) {
                throw ValidationException::withMessages(['kind' => ["This {$what} is not in the class schedule. Say what changed."]]);
            }
            if (trim((string) ($data['kind_note'] ?? '')) === '') {
                throw ValidationException::withMessages(['kind_note' => ["This {$what} is not in the class schedule. Type the reason."]]);
            }
        }

        return ['kind' => $kind, 'kind_note' => $kind ? ($data['kind_note'] ?? null) : null];
    }

    /** One mark for every student who has none yet. */
    public function markRest(Request $request, AttendanceSession $session, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeSession($request, $session);
        abort_if($session->isOpen(), 422, 'Close the session first: students can still scan.');
        $data = $request->validate([
            'status' => ['required', Rule::in(array_keys(config('attendance.statuses')))],
            'period' => ['nullable', 'integer', 'between:1,'.$this->clock->periods($session)],
        ]);
        $this->requireUnlocked($request, $session->attendanceClass, $session, $session->date);
        $sessions->markRest($session, $data['status'], $data['period'] ?? null, $request->user());

        return response()->json(['data' => $this->detail($session)]);
    }

    public function show(Request $request, AttendanceSession $session): JsonResponse
    {
        $this->authorizeSession($request, $session);

        return response()->json(['data' => $this->detail($session)]);
    }

    /** The QR link to show now, and when it changes. Only while the session is open. */
    public function qr(Request $request, AttendanceSession $session, AttendanceQr $qr): JsonResponse
    {
        $this->authorizeSession($request, $session);
        $this->requireEnabled($session->attendanceClass);
        abort_unless($session->isOpen(), 422, 'This session is closed. Open it again to show the QR code.');

        // Showing the code is what starts a session of the day: Late counts from here.
        $period = $this->clock->tick($session);

        return response()->json(['data' => [
            ...$qr->current($session),
            'period' => $period,
            'late_at' => $this->clock->lateAt($session, $period)?->toIso8601String(),
        ]]);
    }

    /** The lecturer picks session 1 or 2 of the day; scans count for it from now on. */
    public function choosePeriod(Request $request, AttendanceSession $session): JsonResponse
    {
        $this->authorizeSession($request, $session);
        abort_unless($session->isOpen(), 422, 'This session is closed. Open it again to show the QR code.');
        $data = $request->validate(['period' => ['required', 'integer', 'between:1,'.$this->clock->periods($session)]]);
        $this->clock->choose($session, (int) $data['period']);

        return response()->json(['data' => $this->detail($session)]);
    }

    public function close(Request $request, AttendanceSession $session, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeSession($request, $session);
        $this->requireUnlocked($request, $session->attendanceClass, $session, $session->date);

        return response()->json(['data' => $this->detail($sessions->close($session))]);
    }

    public function mark(Request $request, AttendanceSession $session, int $student, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeSession($request, $session);
        $data = $request->validate([
            'status' => ['required', Rule::in(array_keys(config('attendance.statuses')))],
            'note' => ['nullable', 'string', 'max:255'],
            // One period, or every period of the meeting when left out.
            'period' => ['nullable', 'integer', 'between:1,'.max(1, (int) $session->attendanceClass->periods_per_meeting)],
        ]);
        abort_unless($session->attendanceClass->everyStudent()->withTrashed()->whereKey($student)->exists(), 422, 'This student is not on the class list.');
        // Their report card still shows these marks, so after the move only the office corrects them.
        abort_if(! $this->isOffice($request) && $session->attendanceClass->everyStudent()->wherePivotNotNull('left_on')->wherePivotNotNull('campus_transfer_id')->whereKey($student)->exists(),
            403, 'This student moved to another campus. Only the office can change these marks.');

        $this->requireUnlocked($request, $session->attendanceClass, $session, $session->date);
        $this->requirePaid($request, $student);
        // While the QR code is up, a lecturer works on the session they chose only.
        abort_if(! $this->isOffice($request) && $session->isOpen() && $this->clock->periods($session) > 1 && (int) ($data['period'] ?? 0) !== $this->clock->period($session),
            403, 'You are taking Session '.$this->clock->period($session).'. Choose the other session first, or close the class.');
        $sessions->mark($session, $student, $data['status'], $data['period'] ?? null, $data['note'] ?? null, $request->user());

        return response()->json(['data' => $this->detail($session)]);
    }

    /**
     * Lets one student scan once more in the running session (internet problem, lost browser, other phone), or
     * takes that back. Their mark stays as it is until they scan.
     */
    public function rescan(Request $request, AttendanceSession $session, int $student): JsonResponse
    {
        $this->authorizeSession($request, $session);
        $allow = $request->validate(['allow' => ['required', 'boolean']])['allow'];
        abort_unless($session->isOpen(), 422, 'This session is closed. Open it again to let a student scan.');
        abort_unless($session->attendanceClass->students()->whereKey($student)->exists(), 422, 'This student is not on the class list.');

        $this->requirePaid($request, $student);
        $period = $this->clock->period($session);
        if ($allow) {
            AttendanceRescan::query()->updateOrCreate(
                ['attendance_session_id' => $session->id, 'student_id' => $student, 'period' => $period],
                ['allowed_by' => $request->user()->id, 'used_at' => null],
            );
        } else {
            AttendanceRescan::query()->waiting($session->id, $period)->where('student_id', $student)->delete();
        }

        return response()->json(['data' => $this->detail($session)]);
    }

    /** The session with every student on the class list and their mark (null = not scanned yet). */
    private function detail(AttendanceSession $session): array
    {
        $session->load('attendanceClass.campus', 'attendanceClass.batch', 'attendanceClass.shift', 'attendanceClass.major.faculty', 'attendanceClass.classGroup', 'attendanceClass.lecturer');
        $class = $session->attendanceClass;
        $periods = range(1, max(1, (int) $class->periods_per_meeting));
        $records = AttendanceRecord::query()->with('changedBy:id,name')->where('attendance_session_id', $session->id)->orderBy('period')->get()->groupBy('student_id');
        // While open: the period now running. Afterwards the first, as the day's answer.
        $current = $session->isOpen() ? $this->clock->period($session) : 1;
        $students = $class->students()->withTrashed()->with('major')->orderBy('name_en')->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id']);

        $rescans = $session->isOpen() ? AttendanceRescan::query()->waiting($session->id, $current)->pluck('student_id')->flip() : collect();

        $unpaid = UnpaidStudents::among($students->modelKeys());
        $office = $this->isOffice(request());
        // Unpaid students who scanned: for the office only.
        $blocked = $office ? DB::table('attendance_blocked_scans')->where('attendance_session_id', $session->id)->get(['student_id', 'period'])->groupBy('student_id') : collect();

        $blocks = AttendanceScanBlock::query()->where('attendance_session_id', $session->id)->get()->groupBy('student_id');

        $rows = $students->map(function ($s) use ($session, $records, $periods, $current, $rescans, $unpaid, $office, $blocked, $blocks) {
            $mine = ($records[$s->id] ?? collect())->keyBy('period');
            $r = $mine->get($current);

            return [
                'student_id' => $s->id,
                'student_code' => $s->student_code,
                'name_en' => $s->name_en,
                'name_kh' => $s->name_kh,
                'gender' => $s->gender,
                'major' => $s->major?->code ?: $s->major?->name_en,
                'status' => $r?->status,
                // Unpaid. Named for what to do: a lecturer is never told why.
                'see_office' => isset($unpaid[$s->id]),
                ...($office ? ['blocked' => ($blocked[$s->id] ?? collect())->pluck('period')->map(fn ($p) => (int) $p)->sort()->values()->all()] : []),
                // One mark per period (null = none yet).
                'marks' => array_map(fn ($p) => $mine->get($p)?->status, $periods),
                // Sessions scanned from a browser this student ID never used before.
                'new_browser' => array_values(array_filter($periods, fn ($p) => (bool) $mine->get($p)?->new_browser)),
                // Why the running session refused them: other_phone or other_id.
                'block' => $session->isOpen() && ($office || ! isset($unpaid[$s->id])) ? ($blocks[$s->id] ?? collect())->firstWhere('period', $current)?->reason : null,
                // Sessions checked in from another student's phone, after an unlock.
                'other_phone_periods' => ($blocks[$s->id] ?? collect())->whereNotNull('guest_at')->pluck('period')->map(fn ($p) => (int) $p)->sort()->values()->all(),
                // Allowed to scan once more, and has not done it yet.
                'can_rescan' => $rescans->has($s->id),
                'source' => $r?->source,
                'scanned_at' => $r?->scanned_at?->toIso8601String(),
                'admin_note' => $s->pivot->admin_note,
                'note' => $r?->note,
                'changed_by' => $r?->changedBy?->name,
            ];
        })->values();

        return [
            'id' => $session->id,
            'periods' => count($periods),
            'period' => $current,
            'started' => $this->clock->started($session),
            'date' => $session->date,
            'kind' => $session->kind,
            'kind_note' => $session->kind_note,
            'starts_at' => $session->starts_at->toIso8601String(),
            'ends_at' => $session->ends_at->toIso8601String(),
            'late_at' => $this->clock->lateAt($session, $current)?->toIso8601String(),
            'is_open' => $session->isOpen(),
            // This user may not change the marks: a day without a QR code that the office has not unlocked.
            'locked' => $this->locked(request(), $class, $session, $session->date),
            'manual_reason' => ManualUnlocks::reason($class, $session->date),
            'opened_at' => $session->opened_at?->toIso8601String(),
            'closed_at' => $session->closed_at?->toIso8601String(),
            'class' => (new AttendanceClassResource($class))->resolve(),
            'totals' => [
                // Students by their mark in that period.
                ...collect(array_keys(config('attendance.statuses')))->mapWithKeys(fn ($s) => [$s => $rows->where('status', $s)->count()])->all(),
                'not_scanned' => $rows->whereNull('status')->where('see_office', false)->count(),
                'students' => $rows->count(),
            ],
            'students' => $rows->all(),
        ];
    }

    /**
     * A day whose QR code was never shown is marked by the lecturer only after the office unlocks it.
     */
    private function locked(Request $request, AttendanceClass $class, ?AttendanceSession $session, string $date): bool
    {
        return ! $this->isOffice($request) && $session?->opened_at === null && ManualUnlocks::reason($class, $date) === null;
    }

    private function requireUnlocked(Request $request, AttendanceClass $class, ?AttendanceSession $session, string $date): void
    {
        abort_if($this->locked($request, $class, $session, $date), 403, "The class was not opened for scanning on this day. Send your reason to the Registrar's Office on Telegram (096 8000 113) and they will let you mark it.");
    }

    private function requirePaid(Request $request, int $student): void
    {
        abort_if(! $this->isOffice($request) && isset(UnpaidStudents::among([$student])[$student]), 403, "This student has to see the Registrar's Office first.");
    }

    private function isOffice(Request $request): bool
    {
        return $request->user()->hasPermission('attendance.create');
    }

    private function requireEnabled(AttendanceClass $class): void
    {
        abort_if($class->disabled_at !== null, 422, 'This class is disabled. Enable it in the class list first.');
    }

    private function authorizeClass(Request $request, AttendanceClass $class): void
    {
        abort_unless(AttendanceClass::query()->visibleTo($request->user())->whereKey($class->id)->exists(), 404);
    }

    private function authorizeSession(Request $request, AttendanceSession $session): void
    {
        abort_unless(AttendanceClass::query()->visibleTo($request->user())->whereKey($session->attendance_class_id)->exists(), 404);
    }
}
