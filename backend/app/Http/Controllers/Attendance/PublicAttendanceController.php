<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Services\Attendance\AttendanceRefused;
use App\Services\Attendance\AttendanceScanner;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * The student's attendance page (/attend/{code}), opened by scanning the lecturer's QR code with the
 * phone camera. No staff login: the phone sends its own token (Authorization: Bearer), given when the
 * student first signed in on it. Rate limited (routes/api.php). Returns only the student's own mark.
 */
class PublicAttendanceController extends Controller
{
    use SpeaksStudentLanguage;

    public function signIn(Request $request, AttendanceScanner $scanner): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'password' => ['required', 'string', 'max:100'],
        ]);

        try {
            $result = $scanner->signIn($data['student_code'], $data['password'], $request->bearerToken(), $request->userAgent());
        } catch (AttendanceRefused $e) {
            return $this->refused($request, $e);
        }

        return response()->json(['data' => $result]);
    }

    public function scan(Request $request, AttendanceScanner $scanner): JsonResponse
    {
        $data = $request->validate([
            'session' => ['required', 'string', 'size:12'],
            'token' => ['required', 'string', 'max:32'],
            'latitude' => ['required', 'numeric', 'between:-90,90'],
            'longitude' => ['required', 'numeric', 'between:-180,180'],
            'accuracy' => ['required', 'numeric', 'min:0'],
        ]);

        $device = $request->bearerToken() ? $scanner->device($request->bearerToken()) : null;
        if (! $device) {
            // No token, or the registrar removed this phone's link: sign in again.
            return response()->json(['reason' => 'signed_out', 'message' => $this->say($request, 'Please sign in first.', 'សូមចូលប្រើប្រាស់ជាមុនសិន។')], 401);
        }

        try {
            ['record' => $record, 'already' => $already, 'session' => $session] = $scanner->scan(
                $device, $data['session'], $data['token'], (float) $data['latitude'], (float) $data['longitude'], (float) $data['accuracy'],
            );
        } catch (AttendanceRefused $e) {
            return $this->refused($request, $e);
        }

        $class = $session->attendanceClass->load('lecturer');
        $student = $record->student()->withTrashed()->first(['id', 'student_code', 'name_en', 'name_kh']);

        return response()->json(['data' => [
            'status' => $record->status,
            'already' => $already,
            'scanned_at' => $record->scanned_at?->toIso8601String(),
            'student' => ['student_code' => $student->student_code, 'name_en' => $student->name_en, 'name_kh' => $student->name_kh],
            'class' => [
                'subject' => $class->subject,
                'room' => $class->room,
                'lecturer' => $class->lecturer?->name_en,
                'lecturer_kh' => $class->lecturer?->name_kh,
                'starts_at' => $session->starts_at->toIso8601String(),
                'late_at' => $session->starts_at->addMinutes($class->late_after_minutes)->toIso8601String(),
            ],
        ]]);
    }

    private function refused(Request $request, AttendanceRefused $e): JsonResponse
    {
        return response()->json(['reason' => $e->reason, 'message' => $this->say($request, $e->en, $e->km)], $e->status);
    }
}
