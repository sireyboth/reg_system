<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Http\Resources\AttendanceClassResource;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Services\Attendance\AttendanceQr;
use App\Services\Attendance\AttendanceSessions;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * A class meeting: the lecturer opens today's session, shows its changing QR code, watches the scans
 * come in, corrects marks and closes it (every period without a mark becomes Unexcused, U).
 */
class AttendanceSessionController extends Controller
{
    public function open(Request $request, AttendanceClass $class, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeClass($request, $class);

        return response()->json(['data' => $this->detail($sessions->openToday($class, $request->user()))]);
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
        abort_unless($session->isOpen(), 422, 'This session is closed. Open it again to show the QR code.');

        return response()->json(['data' => $qr->current($session)]);
    }

    public function close(Request $request, AttendanceSession $session, AttendanceSessions $sessions): JsonResponse
    {
        $this->authorizeSession($request, $session);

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
        abort_unless($session->attendanceClass->students()->withTrashed()->whereKey($student)->exists(), 422, 'This student is not on the class list.');

        $sessions->mark($session, $student, $data['status'], $data['period'] ?? null, $data['note'] ?? null, $request->user());

        return response()->json(['data' => $this->detail($session)]);
    }

    /** The session with every student on the class list and their mark (null = not scanned yet). */
    private function detail(AttendanceSession $session): array
    {
        $session->load('attendanceClass.campus', 'attendanceClass.batch', 'attendanceClass.shift', 'attendanceClass.major.faculty', 'attendanceClass.classGroup', 'attendanceClass.lecturer');
        $class = $session->attendanceClass;
        $periods = range(1, max(1, (int) $class->periods_per_meeting));
        $records = AttendanceRecord::query()->with('changedBy:id,name')->where('attendance_session_id', $session->id)->orderBy('period')->get()->groupBy('student_id');
        $students = $class->students()->withTrashed()->orderBy('name_en')->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender']);

        $rows = $students->map(function ($s) use ($records, $periods) {
            $mine = ($records[$s->id] ?? collect())->keyBy('period');
            $r = $mine->first(); // first period: the scan's answer for the meeting

            return [
                'student_id' => $s->id,
                'student_code' => $s->student_code,
                'name_en' => $s->name_en,
                'name_kh' => $s->name_kh,
                'gender' => $s->gender,
                'status' => $r?->status,
                // One mark per period (null = none yet).
                'marks' => array_map(fn ($p) => $mine->get($p)?->status, $periods),
                'source' => $r?->source,
                'scanned_at' => $r?->scanned_at?->toIso8601String(),
                'distance_m' => $r?->distance_m,
                'note' => $r?->note,
                'changed_by' => $r?->changedBy?->name,
            ];
        })->values();

        return [
            'id' => $session->id,
            'periods' => count($periods),
            'date' => $session->date,
            'starts_at' => $session->starts_at->toIso8601String(),
            'ends_at' => $session->ends_at->toIso8601String(),
            'late_at' => $session->starts_at->addMinutes($class->late_after_minutes)->toIso8601String(),
            'is_open' => $session->isOpen(),
            'opened_at' => $session->opened_at?->toIso8601String(),
            'closed_at' => $session->closed_at?->toIso8601String(),
            'class' => (new AttendanceClassResource($class))->resolve(),
            'totals' => [
                // Students by their first period's mark.
                ...collect(array_keys(config('attendance.statuses')))->mapWithKeys(fn ($s) => [$s => $rows->where('status', $s)->count()])->all(),
                'not_scanned' => $rows->whereNull('status')->count(),
                'students' => $rows->count(),
            ],
            'students' => $rows->all(),
        ];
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
