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
 * It also works the other way: a linked phone cannot sign in with a second ID, so a student cannot check
 * in for a friend from their own phone. Signing out does not undo the link.
 * Some phones open every scan in a new, empty browser (a private tab, the iPhone's Code Scanner), so the token
 * is lost between session 1 and 2: see signInAgainToday.
 *
 * A scan is accepted only when, in this order: the session is open, the QR code is the current one
 * (AttendanceQr) and the student is on the class list. It marks the period that is running (SessionClock):
 * the student scans once in each session of the day, Late after the late limit of that session.
 */
class AttendanceScanner
{
    public function __construct(private AttendanceQr $qr, private SessionClock $clock, private ClassRoster $roster) {}

    /**
     * @param  list<string|null>  $phoneTokens  the tokens this phone already has (kept by the page, and in its cookie)
     * @param  array{session?: ?string, qr?: ?string}  $scan  the QR code that opened the page, if any
     * @return array{token: string, student_code: string, name_en: ?string, name_kh: ?string}
     */
    public function signIn(string $studentCode, string $password, array $phoneTokens, ?string $deviceLabel, ?string $phoneType = null, array $scan = []): array
    {
        $code = mb_strtolower(trim($studentCode));
        $student = Student::query()->whereRaw('lower(student_code) = ?', [$code])->orderByDesc('id')->first();

        // One message for both, so the form does not tell which IDs exist.
        if (! $student || ! hash_equals((string) config('students.portal_password'), $password)) {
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
     * the lecturer changes to session 2. Anyone else needs the registrar to remove the link.
     */
    private function signInAgainToday(AttendanceDevice $device, ?string $deviceLabel, ?string $phoneType, array $scan): string
    {
        $sameKind = $phoneType !== null && $device->phone_type === $phoneType && $device->device_label === $deviceLabel;
        if (! $sameKind || empty($scan['session']) || empty($scan['qr'])) {
            throw $this->otherPhone();
        }
        $session = $this->openSession($scan['session'], $scan['qr']);
        $studentId = $this->listed($session, $device->student_code);
        $scanned = $studentId === null ? collect() : $session->records()->where('student_id', $studentId)->whereNotNull('scanned_at')->pluck('period');
        if ($scanned->isEmpty()) {
            throw $this->otherPhone();
        }
        $period = $this->clock->period($session);
        if ($scanned->contains($period)) {
            throw $this->already($period, $this->clock->periods($session));
        }

        $token = bin2hex(random_bytes(32));
        $device->update(['token_hash' => hash('sha256', $token), 'is_new' => true]);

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

        // The first scan of a browser is marked: a website cannot tell a phone from another browser on it, so the
        // lecturer and the office see where one phone may have been used for a friend. It never blocks the scan.
        $newBrowser = $device->is_new;
        $device->update(['last_used_at' => now(), 'is_new' => false]);

        $period = $this->clock->tick($session);
        $key = ['attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $period];
        $now = CarbonImmutable::now();
        try {
            // The first scan of the session counts; scanning again, or after the lecturer marked, changes nothing.
            $record = AttendanceRecord::query()->firstOrCreate($key, [
                'status' => $now->greaterThan($this->clock->lateAt($session, $period)) ? 'late' : 'present',
                'source' => 'scan',
                'scanned_at' => $now,
                'new_browser' => $newBrowser,
            ]);
        } catch (UniqueConstraintViolationException) {
            $record = AttendanceRecord::query()->where($key)->firstOrFail();
        }
        if ($newBrowser && ! $record->new_browser) {
            $record->update(['new_browser' => true]); // already marked before this browser scanned
        }

        return ['record' => $record, 'already' => ! $record->wasRecentlyCreated, 'session' => $session, 'period' => $period];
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
            'This phone is already linked to another student ID. One phone can be used for one student only. If this is a mistake, ask the Registrar\'s Office.',
            'ទូរស័ព្ទនេះត្រូវបានភ្ជាប់ជាមួយអត្តលេខនិស្សិតផ្សេងរួចហើយ។ ទូរស័ព្ទមួយអាចប្រើបានសម្រាប់និស្សិតម្នាក់ប៉ុណ្ណោះ។ ប្រសិនបើមានការភាន់ច្រឡំ សូមទាក់ទងការិយាល័យសិក្សា។',
            423,
        );
    }

    private function otherPhone(): AttendanceRefused
    {
        return new AttendanceRefused(
            'other_phone',
            'Your student ID is linked to another phone or browser. On your own phone, scan with the Camera app, not in a private tab. If you changed your phone, ask the Registrar\'s Office to remove the link.',
            'អត្តលេខរបស់អ្នកត្រូវបានភ្ជាប់ជាមួយទូរស័ព្ទ ឬកម្មវិធីរុករកផ្សេង។ បើជាទូរស័ព្ទរបស់អ្នក សូមស្កេនដោយកម្មវិធីកាមេរ៉ា មិនមែនក្នុងផ្ទាំងឯកជន (Private) ទេ។ បើអ្នកប្តូរទូរស័ព្ទ សូមសុំការិយាល័យសិក្សាដោះការភ្ជាប់។',
            423,
        );
    }
}
