<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceDevice;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceRescan;
use App\Models\Attendance\AttendanceSession;
use App\Models\Student;
use App\Services\Students\StudentSignIn;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * The student's side: signing in on their phone and scanning the lecturer's QR code.
 *
 * Sign in = student ID + the student's password (StudentSignIn). Because many students keep the default, the first phone that signs in with an ID is linked to it, and from then on only
 * that phone can scan for the ID; the registrar removes the link when the student changes phone.
 * It also works the other way: a linked phone cannot sign in with a second ID, so a student cannot check
 * in for a friend from their own phone. Signing out does not undo the link.
 * Some phones open every scan in a new, empty browser (a private tab, the iPhone's Code Scanner), so the token
 * is lost between session 1 and 2: see signInAgainToday.
 * When something went wrong (no internet, lost browser), the lecturer or the office allows one more scan: AttendanceRescan.
 *
 * A scan is accepted only when, in this order: the session is open, the QR code is the current one
 * (AttendanceQr) and the student is on the class list. It marks the period that is running (SessionClock):
 * the student scans once in each session of the day, Late after the late limit of that session.
 */
class AttendanceScanner
{
    public function __construct(private AttendanceQr $qr, private SessionClock $clock, private ClassRoster $roster, private StudentSignIn $passwords) {}

    /**
     * @param  list<string|null>  $phoneTokens  the tokens this phone already has (kept by the page, and in its cookie)
     * @param  array{session?: ?string, qr?: ?string}  $scan  the QR code that opened the page, if any
     * @return array{token: string, student_code: string, name_en: ?string, name_kh: ?string}
     */
    public function signIn(string $studentCode, string $password, array $phoneTokens, ?string $deviceLabel, ?string $phoneType = null, array $scan = []): array
    {
        $code = mb_strtolower(trim($studentCode));
        $student = Student::query()->whereRaw('lower(student_code) = ?', [$code])->orderByDesc('id')->first();

        [$result] = $student ? $this->passwords->attempt($code, $password) : [StudentSignIn::WRONG];
        if ($result === StudentSignIn::LOCKED) {
            throw new AttendanceRefused('locked', "This ID is locked after too many wrong passwords. Please ask the Registrar's Office to open it.", 'គណនីនេះត្រូវបានចាក់សោ ដោយសារវាយពាក្យសម្ងាត់ខុសច្រើនដង។ សូមទាក់ទងការិយាល័យសិក្សាដើម្បីបើកវិញ។');
        }
        // One message for an unknown ID and a wrong password, so the form does not tell which IDs exist.
        if ($result !== StudentSignIn::OK) {
            throw new AttendanceRefused('credentials', 'Student ID or password is incorrect.', 'អត្តលេខនិស្សិត ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។');
        }

        $deviceLabel = $deviceLabel ? mb_substr($deviceLabel, 0, 150) : null;
        $tokens = collect($phoneTokens)->filter()->keyBy(fn (string $token) => hash('sha256', $token));
        $linked = AttendanceDevice::query()->whereIn('token_hash', $tokens->keys())->get(); // the ID(s) of this phone
        if ($own = $linked->firstWhere('student_code', $code)) {
            $token = $tokens[$own->token_hash];
        } elseif ($linked->isNotEmpty()) {
            throw $this->otherId();
        } elseif ($device = AttendanceDevice::query()->where('student_code', $code)->first()) {
            $token = $this->signInAgainToday($device, $deviceLabel, $phoneType, $scan);
        } else {
            $token = bin2hex(random_bytes(32));
            try {
                AttendanceDevice::create([
                    'student_code' => $code,
                    'token_hash' => hash('sha256', $token),
                    'device_label' => $deviceLabel,
                    'phone_type' => $phoneType,
                    'linked_at' => now(),
                    'is_new' => true,
                ]);
            } catch (UniqueConstraintViolationException) {
                // Another phone linked this ID at the same moment.
                throw $this->otherPhone();
            }
        }

        return ['token' => $token, 'student_code' => $student->student_code, 'name_en' => $student->name_en, 'name_kh' => $student->name_kh];
    }

    /**
     * A linked ID without its token. Accepted only when the student already scanned this class today, stands in
     * front of the lecturer's current QR code and uses the same kind of phone; the link moves to the new token.
     * Phones of one model look alike, so this is not proof of the same phone: that is why it is limited to a
     * student who was already here today, and to a session they have not scanned yet: after session 1, not before
     * the lecturer changes to session 2. Anyone else needs the lecturer or the office to allow one more scan
     * (then any phone or browser is accepted, and marked "New browser"), or the registrar to remove the link.
     */
    private function signInAgainToday(AttendanceDevice $device, ?string $deviceLabel, ?string $phoneType, array $scan): string
    {
        if (empty($scan['session']) || empty($scan['qr'])) {
            throw $this->otherPhone();
        }
        $session = $this->openSession($scan['session'], $scan['qr']);
        $studentId = $this->listed($session, $device->student_code);
        $period = $this->clock->period($session);
        if ($studentId !== null && AttendanceRescan::query()->waiting($session->id, $period)->where('student_id', $studentId)->exists()) {
            return $this->moveLink($device, ['device_label' => $deviceLabel, 'phone_type' => $phoneType]);
        }

        $sameKind = $phoneType !== null && $device->phone_type === $phoneType && $device->device_label === $deviceLabel;
        if (! $sameKind) {
            throw $this->otherPhone();
        }
        $scanned = $studentId === null ? collect() : $session->records()->where('student_id', $studentId)->whereNotNull('scanned_at')->pluck('period');
        if ($scanned->isEmpty()) {
            throw $this->otherPhone();
        }
        if ($scanned->contains($period)) {
            throw $this->already($period, $this->clock->periods($session));
        }

        return $this->moveLink($device);
    }

    /** Links the ID to a new token; the old phone or browser stops working for it. */
    private function moveLink(AttendanceDevice $device, array $phone = []): string
    {
        $token = bin2hex(random_bytes(32));
        $device->update([...$phone, 'token_hash' => hash('sha256', $token), 'is_new' => true]);

        return $token;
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
        $session = $this->openSession($sessionCode, $qrToken);
        $studentId = $this->listed($session, $device->student_code);
        if ($studentId === null) {
            // Moved to this class a moment ago: bring the list up to date and look once more.
            $this->roster->sync($session->attendanceClass);
            $studentId = $this->listed($session, $device->student_code);
        }
        if ($studentId === null) {
            throw new AttendanceRefused('not_in_class', 'You are not on the list of this class. Ask your lecturer or the Registrar\'s Office.', 'អ្នកមិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់នេះទេ។ សូមសួរសាស្ត្រាចារ្យ ឬការិយាល័យសិក្សា។');
        }

        if (isset(UnpaidStudents::among([$studentId])[$studentId])) {
            // Not a mark: kept apart for the office, which sees it as a red P.
            DB::table('attendance_blocked_scans')->insertOrIgnore([
                'attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $this->clock->tick($session), 'created_at' => now(),
            ]);
            throw new AttendanceRefused('unpaid', "You cannot check in yet. Please see the Registrar's Office.", 'អ្នកមិនទាន់អាចស្រង់វត្តមានបានទេ។ សូមទាក់ទងការិយាល័យសិក្សា។');
        }

        // The first scan of a browser is marked: a website cannot tell a phone from another browser on it, so the
        // lecturer and the office see where one phone may have been used for a friend. It never blocks the scan.
        $newBrowser = $device->is_new;
        $device->update(['last_used_at' => now(), 'is_new' => false]);

        $period = $this->clock->tick($session);
        $key = ['attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $period];
        $now = CarbonImmutable::now();
        $status = $now->greaterThan($this->clock->lateAt($session, $period)) ? 'late' : 'present';
        try {
            // The first scan of the session counts; scanning again, or after the lecturer marked, changes nothing.
            $record = AttendanceRecord::query()->firstOrCreate($key, [
                'status' => $status,
                'source' => 'scan',
                'scanned_at' => $now,
                'new_browser' => $newBrowser,
            ]);
        } catch (UniqueConstraintViolationException) {
            $record = AttendanceRecord::query()->where($key)->firstOrFail();
        }
        $already = ! $record->wasRecentlyCreated;
        // One more scan was allowed. Counted in the update itself, so two scans at once cannot both use it.
        $again = AttendanceRescan::query()->waiting($session->id, $period)->where('student_id', $studentId)->update(['used_at' => $now]) > 0;
        if ($again && $already) {
            $already = false;
            $record->update([
                // Present or Late stays: scanning again later must not turn Present into Late.
                'status' => in_array($record->status, ['present', 'late'], true) ? $record->status : $status,
                'source' => 'scan',
                'scanned_at' => $now,
                'changed_by' => null,
            ]);
        }
        if ($newBrowser && ! $record->new_browser) {
            $record->update(['new_browser' => true]); // already marked before this browser scanned
        }

        return ['record' => $record, 'already' => $already, 'session' => $session, 'period' => $period];
    }

    /** The open session of a QR code that is still current. */
    private function openSession(string $sessionCode, string $qrToken): AttendanceSession
    {
        $session = AttendanceSession::query()->with('attendanceClass')->where('code', $sessionCode)->first();
        if (! $session || ! $session->isOpen()) {
            throw new AttendanceRefused('closed', 'This class is not taking attendance now.', 'ថ្នាក់នេះមិនកំពុងស្រង់វត្តមានទេឥឡូវនេះ។');
        }
        if (! $this->qr->isValid($session, $qrToken)) {
            throw new AttendanceRefused('expired', 'This QR code has expired. Scan the code on the screen again.', 'កូដ QR នេះផុតកំណត់ហើយ។ សូមស្កេនកូដនៅលើអេក្រង់ម្តងទៀត។');
        }

        return $session;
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

    private function already(int $period, int $periods): AttendanceRefused
    {
        $next = $period + 1;

        return $period < $periods
            ? new AttendanceRefused('already', "You already checked in for session {$period}. Scan again only when your lecturer shows session {$next}.", "អ្នកបានស្រង់វត្តមានវគ្គទី{$period}រួចហើយ។ សូមស្កេនម្តងទៀត តែនៅពេលសាស្ត្រាចារ្យបង្ហាញវគ្គទី{$next}ប៉ុណ្ណោះ។")
            : new AttendanceRefused('already', 'You already checked in. You do not need to scan again today.', 'អ្នកបានស្រង់វត្តមានរួចហើយ។ មិនចាំបាច់ស្កេនម្តងទៀតទេថ្ងៃនេះ។');
    }

    /** Does not say which ID the phone belongs to. */
    private function otherId(): AttendanceRefused
    {
        return new AttendanceRefused(
            'other_id',
            'This phone is linked to another student ID. If this is a mistake, ask the Registrar\'s Office.',
            'ទូរស័ព្ទនេះត្រូវបានភ្ជាប់ជាមួយអត្តលេខនិស្សិតផ្សេងរួចហើយ។ ប្រសិនបើមានការភាន់ច្រឡំ សូមទាក់ទងការិយាល័យសិក្សា។',
            423,
        );
    }

    private function otherPhone(): AttendanceRefused
    {
        return new AttendanceRefused(
            'other_phone',
            'Your student ID is linked to another phone or browser. Ask your lecturer to mark you, or the Registrar\'s Office to unlink the old phone.',
            'អត្តលេខរបស់អ្នកត្រូវបានភ្ជាប់ជាមួយទូរស័ព្ទ ឬកម្មវិធីរុករកផ្សេង។ សូមសុំសាស្ត្រាចារ្យកត់វត្តមានឱ្យ ឬសុំការិយាល័យសិក្សាផ្តាច់ទូរស័ព្ទចាស់។',
            423,
        );
    }
}
