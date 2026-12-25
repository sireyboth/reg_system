<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Models\Student;
use App\Services\Attendance\AbsenceRules;
use App\Services\Attendance\AttendanceRefused;
use App\Services\Attendance\AttendanceScanner;
use App\Services\Attendance\EGrade;
use App\Services\Attendance\ReportCard;
use App\Services\Attendance\SessionClock;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The student's attendance page (/attend/{code}), opened by scanning the lecturer's QR code with the
 * phone camera. No staff login: the phone sends its own token (Authorization: Bearer), given when the
 * student first signed in on it. Rate limited (routes/api.php). Returns only the student's own mark.
 */
class PublicAttendanceController extends Controller
{
    use SpeaksStudentLanguage;

    /**
     * Keeps the phone's token where the page cannot remove it (httpOnly), so signing out does not free the phone
     * for another student ID. 400 days is the longest a browser keeps a cookie; every scan renews it.
     */
    private const PHONE_COOKIE = 'attendance_phone';

    private const PHONE_COOKIE_MINUTES = 400 * 24 * 60;

    public function signIn(Request $request, AttendanceScanner $scanner): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'password' => ['required', 'string', 'max:100'],
            'phone_type' => ['nullable', 'string', 'max:100'],
            // The QR code that opened the page, when signing in to check in.
            'session' => ['nullable', 'string', 'size:12'],
            'token' => ['nullable', 'string', 'max:32'],
        ]);

        try {
            $result = $scanner->signIn($data['student_code'], $data['password'], [$request->bearerToken(), $request->cookie(self::PHONE_COOKIE)],
                $request->userAgent(), $data['phone_type'] ?? null, ['session' => $data['session'] ?? null, 'qr' => $data['token'] ?? null]);
        } catch (AttendanceRefused $e) {
            return $this->refused($request, $e);
        }

        return $this->rememberPhone(response()->json(['data' => $result]), $result['token']);
    }

    public function scan(Request $request, AttendanceScanner $scanner, SessionClock $clock): JsonResponse
    {
        $data = $request->validate([
            'session' => ['required', 'string', 'size:12'],
            'token' => ['required', 'string', 'max:32'],
        ]);

        $device = $request->bearerToken() ? $scanner->device($request->bearerToken()) : null;
        if (! $device) {
            // No token, or the registrar removed this phone's link: sign in again.
            return response()->json(['reason' => 'signed_out', 'message' => $this->say($request, 'Please sign in first.', 'សូមចូលប្រើប្រាស់ជាមុនសិន។')], 401);
        }

        try {
            ['record' => $record, 'already' => $already, 'session' => $session, 'period' => $period] = $scanner->scan($device, $data['session'], $data['token']);
        } catch (AttendanceRefused $e) {
            return $this->refused($request, $e);
        }

        $class = $session->attendanceClass->load('lecturer');
        $student = $record->student()->withTrashed()->first(['id', 'student_code', 'name_en', 'name_kh']);

        // The student's own count in this class, so a warning is seen at every scan.
        $totals = EGrade::markCounts([$class->id], [$record->student_id])["{$class->id}-{$record->student_id}"];
        $absences = AbsenceRules::absences($totals);

        return $this->rememberPhone(response()->json(['data' => [
            'period' => $period,
            'periods' => $clock->periods($session),
            'totals' => $totals,
            'absences' => $absences,
            'alert' => AbsenceRules::alert($absences),
            'status' => $record->status,
            'already' => $already,
            'scanned_at' => $record->scanned_at?->toIso8601String(),
            'student' => ['student_code' => $student->student_code, 'name_en' => $student->name_en, 'name_kh' => $student->name_kh],
            'class' => [
                'subject' => $class->subject,
                'room' => $class->room,
                'lecturer' => $class->lecturer?->name_en,
                'lecturer_kh' => $class->lecturer?->name_kh,
                'late_at' => $clock->lateAt($session, $period)?->toIso8601String(),
            ],
        ]]), $request->bearerToken());
    }

    /** The student's own report card, on screen as often as they like. */
    public function report(Request $request, AttendanceScanner $scanner, ReportCard $cards): JsonResponse
    {
        return $this->reportFor($request, $scanner, $cards, download: false);
    }

    /** The same card to save as a PDF: 3 times in one semester. */
    public function downloadReport(Request $request, AttendanceScanner $scanner, ReportCard $cards): JsonResponse
    {
        return $this->reportFor($request, $scanner, $cards, download: true);
    }

    private function reportFor(Request $request, AttendanceScanner $scanner, ReportCard $cards, bool $download): JsonResponse
    {
        $device = $request->bearerToken() ? $scanner->device($request->bearerToken()) : null;
        if (! $device) {
            return response()->json(['reason' => 'signed_out', 'message' => $this->say($request, 'Please sign in first.', 'សូមចូលប្រើប្រាស់ជាមុនសិន។')], 401);
        }
        // The portal password is shared, so it does not prove who is asking. A phone that has checked in from a
        // class does: scores are shown only on such a phone.
        if (! $device->last_used_at) {
            return response()->json(['reason' => 'scan_first', 'message' => $this->say($request,
                'Your report opens after this phone has checked in to a class once.',
                'របាយការណ៍របស់អ្នកនឹងបើកបាន បន្ទាប់ពីទូរស័ព្ទនេះបានស្រង់វត្តមានក្នុងថ្នាក់ម្តង។')], 403);
        }

        $none = fn () => response()->json(['reason' => 'no_classes', 'message' => $this->say($request, 'You are not in any class yet.', 'អ្នកមិនទាន់មានឈ្មោះក្នុងថ្នាក់ណាមួយទេ។')], 404);
        $studentId = null;
        $terms = [];
        foreach (Student::query()->whereRaw('lower(student_code) = ?', [$device->student_code])->orderByDesc('id')->pluck('id') as $id) {
            if ($terms = $cards->terms($id)) {
                $studentId = $id;
                break;
            }
        }
        if (! $studentId) {
            return $none();
        }
        $term = $terms[0];
        $limit = (int) config('attendance.student_report_downloads');
        $mine = ['student_code' => $device->student_code, 'year_level' => $term['year_level'], 'semester' => $term['semester']];

        // Counted under a lock on the phone's row, so two taps at once cannot both be the last one.
        $used = DB::transaction(function () use ($device, $mine, $limit, $download) {
            $device->newQuery()->whereKey($device->id)->lockForUpdate()->first();
            $used = DB::table('attendance_report_downloads')->where($mine)->count();
            if ($download && $used < $limit) {
                DB::table('attendance_report_downloads')->insert([...$mine, 'created_at' => now()]);

                return $used + 1;
            }

            return $download ? null : $used;
        });
        if ($used === null) {
            return response()->json(['reason' => 'download_limit', 'message' => $this->say($request,
                "You have already downloaded your report {$limit} times this semester. Ask the Registrar's Office for another copy.",
                "អ្នកបានទាញយករបាយការណ៍ {$limit} ដងរួចហើយក្នុងឆមាសនេះ។ សូមទាក់ទងការិយាល័យសិក្សា ប្រសិនបើត្រូវការបន្ថែម។")], 422);
        }
        $card = $cards->cards([$studentId], $term['year_level'], $term['semester'])[0] ?? null;

        return $card ? response()->json(['data' => $card, 'downloads_left' => $limit - $used]) : $none();
    }

    private function rememberPhone(JsonResponse $response, string $token): JsonResponse
    {
        return $response->withCookie(cookie(self::PHONE_COOKIE, $token, self::PHONE_COOKIE_MINUTES, httpOnly: true));
    }

    private function refused(Request $request, AttendanceRefused $e): JsonResponse
    {
        return response()->json(['reason' => $e->reason, 'message' => $this->say($request, $e->en, $e->km)], $e->status);
    }
}
