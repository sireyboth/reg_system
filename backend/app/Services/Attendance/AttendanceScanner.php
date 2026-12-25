<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceDevice;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\Student;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * The student's side: signing in on their phone and scanning the lecturer's QR code.
 *
 * Sign in = student ID + the ID card portal password (students.portal_password, shared). Because the
 * password is shared, the first phone that signs in with an ID is linked to it, and from then on only
 * that phone can scan for the ID; the registrar removes the link when the student changes phone.
 *
 * A scan is accepted only when, in this order: the session is open, the QR code is the current one
 * (AttendanceQr) and the student is on the class list. It marks the period that is running (SessionClock):
 * the student scans once in each session of the day, Late after the late limit of that session.
 */
class AttendanceScanner
{
    public function __construct(private AttendanceQr $qr, private SessionClock $clock, private ClassRoster $roster) {}

    /**
     * @param  string|null  $phoneToken  the token this phone already has, if any
     * @return array{token: string, student_code: string, name_en: ?string, name_kh: ?string}
     */
    public function signIn(string $studentCode, string $password, ?string $phoneToken, ?string $deviceLabel): array
    {
        $code = mb_strtolower(trim($studentCode));
        $student = Student::query()->whereRaw('lower(student_code) = ?', [$code])->orderByDesc('id')->first();

        // One message for both, so the form does not tell which IDs exist.
        if (! $student || ! hash_equals((string) config('students.portal_password'), $password)) {
            throw new AttendanceRefused('credentials', 'Student ID or password is incorrect.', 'អត្តលេខនិស្សិត ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។');
        }

        $device = AttendanceDevice::query()->where('student_code', $code)->first();
        if ($device) {
            if ($phoneToken === null || ! hash_equals($device->token_hash, hash('sha256', $phoneToken))) {
                throw $this->otherPhone();
            }
            $token = $phoneToken;
        } else {
            $token = bin2hex(random_bytes(32));
            try {
                AttendanceDevice::create([
                    'student_code' => $code,
                    'token_hash' => hash('sha256', $token),
                    'device_label' => $deviceLabel ? mb_substr($deviceLabel, 0, 150) : null,
                    'linked_at' => now(),
                ]);
            } catch (UniqueConstraintViolationException) {
                // Another phone linked this ID at the same moment.
                throw $this->otherPhone();
            }
        }

        return ['token' => $token, 'student_code' => $student->student_code, 'name_en' => $student->name_en, 'name_kh' => $student->name_kh];
    }

    /** The phone link of a token, or null when it is unknown (removed by the registrar). */
    public function device(string $phoneToken): ?AttendanceDevice
    {
        return AttendanceDevice::query()->where('token_hash', hash('sha256', $phoneToken))->first();
    }

    /**
     * @return array{record: AttendanceRecord, already: bool, session: AttendanceSession, period: int}
     */
    public function scan(AttendanceDevice $device, string $sessionCode, string $qrToken): array
    {
        $session = AttendanceSession::query()->with('attendanceClass')->where('code', $sessionCode)->first();
        if (! $session || ! $session->isOpen()) {
            throw new AttendanceRefused('closed', 'This class is not taking attendance now.', 'ថ្នាក់នេះមិនកំពុងស្រង់វត្តមានទេឥឡូវនេះ។');
        }
        if (! $this->qr->isValid($session, $qrToken)) {
            throw new AttendanceRefused('expired', 'This QR code has expired. Scan the code on the screen again.', 'កូដ QR នេះផុតកំណត់ហើយ។ សូមស្កេនកូដនៅលើអេក្រង់ម្តងទៀត។');
        }

        $studentId = $this->listed($session, $device->student_code);
        if ($studentId === null) {
            // Moved to this class a moment ago: bring the list up to date and look once more.
            $this->roster->sync($session->attendanceClass);
            $studentId = $this->listed($session, $device->student_code);
        }
        if ($studentId === null) {
            throw new AttendanceRefused('not_in_class', 'You are not on the list of this class. Ask your lecturer or the Registrar\'s Office.', 'អ្នកមិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់នេះទេ។ សូមសួរសាស្ត្រាចារ្យ ឬការិយាល័យសិក្សា។');
        }

        $device->update(['last_used_at' => now()]);

        $period = $this->clock->tick($session);
        $key = ['attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $period];
        $now = CarbonImmutable::now();
        try {
            // The first scan of the session counts; scanning again, or after the lecturer marked, changes nothing.
            $record = AttendanceRecord::query()->firstOrCreate($key, [
                'status' => $now->greaterThan($this->clock->lateAt($session, $period)) ? 'late' : 'present',
                'source' => 'scan',
                'scanned_at' => $now,
            ]);
        } catch (UniqueConstraintViolationException) {
            $record = AttendanceRecord::query()->where($key)->firstOrFail();
        }

        return ['record' => $record, 'already' => ! $record->wasRecentlyCreated, 'session' => $session, 'period' => $period];
    }

    /** Any registration of this student ID on the class list (an ID may have several registrations). */
    private function listed(AttendanceSession $session, string $studentCode): ?int
    {
        return DB::table('attendance_class_students as c')
            ->join('students as s', 's.id', '=', 'c.student_id')
            ->where('c.attendance_class_id', $session->attendance_class_id)
            ->whereNull('c.left_on')
            ->whereRaw('lower(s.student_code) = ?', [$studentCode])
            ->whereNull('s.deleted_at')
            ->value('s.id');
    }

    private function otherPhone(): AttendanceRefused
    {
        return new AttendanceRefused(
            'other_phone',
            'Your student ID is linked to another phone. Scan with that phone, or ask the Registrar\'s Office to remove the link.',
            'អត្តលេខរបស់អ្នកត្រូវបានភ្ជាប់ជាមួយទូរស័ព្ទផ្សេង។ សូមស្កេនដោយទូរស័ព្ទនោះ ឬសុំការិយាល័យសិក្សាដោះការភ្ជាប់។',
            423,
        );
    }
}
