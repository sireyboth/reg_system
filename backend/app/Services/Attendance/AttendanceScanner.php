<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceDevice;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\Campus;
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
 * (AttendanceQr), the student is on the class list, and the phone is inside the campus circle.
 * Scanning after start time + the late limit marks the student Late.
 */
class AttendanceScanner
{
    public function __construct(private AttendanceQr $qr) {}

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
     * @return array{record: AttendanceRecord, already: bool, session: AttendanceSession}
     */
    public function scan(AttendanceDevice $device, string $sessionCode, string $qrToken, float $latitude, float $longitude, float $accuracy): array
    {
        $session = AttendanceSession::query()->with('attendanceClass')->where('code', $sessionCode)->first();
        if (! $session || ! $session->isOpen()) {
            throw new AttendanceRefused('closed', 'This class is not taking attendance now.', 'ថ្នាក់នេះមិនកំពុងស្រង់វត្តមានទេឥឡូវនេះ។');
        }
        if (! $this->qr->isValid($session, $qrToken)) {
            throw new AttendanceRefused('expired', 'This QR code has expired. Scan the code on the screen again.', 'កូដ QR នេះផុតកំណត់ហើយ។ សូមស្កេនកូដនៅលើអេក្រង់ម្តងទៀត។');
        }

        // Any registration of this student ID on the class list (an ID may have several registrations).
        $studentId = DB::table('attendance_class_students as c')
            ->join('students as s', 's.id', '=', 'c.student_id')
            ->where('c.attendance_class_id', $session->attendance_class_id)
            ->whereRaw('lower(s.student_code) = ?', [$device->student_code])
            ->whereNull('s.deleted_at')
            ->value('s.id');
        if ($studentId === null) {
            throw new AttendanceRefused('not_in_class', 'You are not on the list of this class. Ask your lecturer or the Registrar\'s Office.', 'អ្នកមិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់នេះទេ។ សូមសួរសាស្ត្រាចារ្យ ឬការិយាល័យសិក្សា។');
        }

        $distance = $this->checkLocation($session->attendanceClass->campus_id, $latitude, $longitude, $accuracy);

        $device->update(['last_used_at' => now()]);

        // The first period's mark is the student's answer for the meeting.
        $firstPeriod = fn () => AttendanceRecord::query()->where('attendance_session_id', $session->id)->where('student_id', $studentId)->orderBy('period')->first();
        if ($existing = $firstPeriod()) {
            return ['record' => $existing, 'already' => true, 'session' => $session];
        }

        $now = CarbonImmutable::now();
        $lateAfter = $session->starts_at->addMinutes($session->attendanceClass->late_after_minutes);
        $periods = range(1, max(1, (int) $session->attendanceClass->periods_per_meeting));
        try {
            // One scan marks every period of the meeting (the lecturer may change one later), except a period
            // the lecturer already marked.
            DB::transaction(function () use ($session, $studentId, $periods, $now, $lateAfter, $distance) {
                $taken = AttendanceRecord::query()->where('attendance_session_id', $session->id)->where('student_id', $studentId)->pluck('period')->all();
                foreach (array_diff($periods, $taken) as $period) {
                    AttendanceRecord::create([
                        'attendance_session_id' => $session->id,
                        'student_id' => $studentId,
                        'period' => $period,
                        'status' => $now->greaterThan($lateAfter) ? 'late' : 'present',
                        'source' => 'scan',
                        'scanned_at' => $now,
                        'distance_m' => $distance,
                    ]);
                }
            });
        } catch (UniqueConstraintViolationException) {
            // The same phone scanned twice at the same moment: keep the first.
            return ['record' => $firstPeriod(), 'already' => true, 'session' => $session];
        }

        return ['record' => $firstPeriod(), 'already' => false, 'session' => $session];
    }

    /** @return int metres from the campus location; refused when outside the campus or too rough. */
    private function checkLocation(int $campusId, float $latitude, float $longitude, float $accuracy): int
    {
        $campus = Campus::query()->find($campusId);
        if (! $campus || $campus->latitude === null || $campus->longitude === null) {
            throw new AttendanceRefused('no_campus_location', 'The campus location is not set yet. Tell your lecturer.', 'ទីតាំងសាខាមិនទាន់បានកំណត់ទេ។ សូមប្រាប់សាស្ត្រាចារ្យ។');
        }
        if ($accuracy > (int) config('attendance.max_gps_accuracy_m')) {
            throw new AttendanceRefused('gps_rough', 'Your location is not exact enough. Turn on GPS (precise location), move near a window and try again.', 'ទីតាំងរបស់អ្នកមិនច្បាស់គ្រប់គ្រាន់ទេ។ សូមបើក GPS (ទីតាំងច្បាស់លាស់) ទៅជិតបង្អួច ហើយព្យាយាមម្តងទៀត។');
        }

        $distance = (int) round(self::distance((float) $campus->latitude, (float) $campus->longitude, $latitude, $longitude));
        $radius = (int) ($campus->attendance_radius_m ?: config('attendance.campus_radius_m'));
        if ($distance > $radius) {
            throw new AttendanceRefused('outside', "You are not inside the campus (about {$distance} m away). Scan from the classroom.", "អ្នកមិននៅក្នុងសាខាទេ (ចម្ងាយប្រហែល {$distance} ម៉ែត្រ)។ សូមស្កេនពីក្នុងថ្នាក់។");
        }

        return $distance;
    }

    /** Metres between two points (haversine). */
    public static function distance(float $lat1, float $lng1, float $lat2, float $lng2): float
    {
        $r = 6371000;
        $dLat = deg2rad($lat2 - $lat1);
        $dLng = deg2rad($lng2 - $lng1);
        $a = sin($dLat / 2) ** 2 + cos(deg2rad($lat1)) * cos(deg2rad($lat2)) * sin($dLng / 2) ** 2;

        return 2 * $r * asin(min(1, sqrt($a)));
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
