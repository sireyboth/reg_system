<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceDevice;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceRescan;
use App\Models\Attendance\AttendanceScanBlock;
use App\Models\Attendance\AttendanceSession;
use App\Models\Student;
use App\Services\Students\StudentSignIn;
use Carbon\CarbonImmutable;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Support\Facades\DB;

/**
 * The student's side: signing in on their phone and scanning the lecturer's QR code.
 *
 * Checking in: the student types only their ID, accepted with the current QR code of a class they are on the list
 * of (no password, confirmed 2026-12-27). The first phone an ID is used on is linked to it, and from then on only
 * that phone can scan for the ID; a linked phone cannot be used for a second ID. Signing out undoes neither.
 * The report page has no QR code, so there the student still needs the password (StudentSignIn).
 * A new phone or browser needs the lecturer (AttendanceRescan) or the office (removes the link) to enable it.
 *
 * One ID, one phone. A refusal for another phone or another ID is kept (AttendanceScanBlock) so the lecturer
 * sees it in the list and may enable that student. Unpaid students cannot be enabled by a lecturer.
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
     * @return array{token: string, student_code: string, name_en: ?string, name_kh: ?string}|array{guest: array}
     *                                                                                                  guest = checked in from another student's phone, which stays theirs
     */
    public function signIn(string $studentCode, ?string $password, array $phoneTokens, ?string $deviceLabel, ?string $phoneType = null, array $scan = []): array
    {
        $code = mb_strtolower(trim($studentCode));
        if (! empty($scan['session']) && ! empty($scan['qr'])) {
            $studentId = $this->listedNow($this->openSession($scan['session'], $scan['qr']), $code);
            $student = Student::query()->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)->findOrFail($studentId);
        } else {
            $student = $this->withPassword($code, (string) $password);
        }

        $deviceLabel = $deviceLabel ? mb_substr($deviceLabel, 0, 150) : null;
        $tokens = collect($phoneTokens)->filter()->keyBy(fn (string $token) => hash('sha256', $token));
        $linked = AttendanceDevice::query()->whereIn('token_hash', $tokens->keys())->get(); // the ID(s) of this phone
        if ($own = $linked->firstWhere('student_code', $code)) {
            $token = $tokens[$own->token_hash];
        } elseif ($linked->isNotEmpty()) {
            if ($guest = $this->guestScan($code, $scan)) {
                return ['guest' => $guest];
            }
            throw $this->otherId();
        } elseif ($device = AttendanceDevice::query()->where('student_code', $code)->first()) {
            $token = $this->enabledOnNewPhone($device, $deviceLabel, $phoneType, $scan);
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

    /** The report page: no QR code proves the student is here, so their password does. */
    private function withPassword(string $code, string $password): Student
    {
        $student = Student::query()->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)->whereRaw('lower(student_code) = ?', [$code])->orderByDesc('id')->first();

        [$result] = $student ? $this->passwords->attempt($code, $password) : [StudentSignIn::WRONG];
        if ($result === StudentSignIn::LOCKED) {
            throw new AttendanceRefused('locked', "This ID is locked after too many wrong passwords. Please ask the Registrar's Office to open it.", 'គណនីនេះត្រូវបានចាក់សោ ដោយសារវាយពាក្យសម្ងាត់ខុសច្រើនដង។ សូមទាក់ទងការិយាល័យសិក្សាដើម្បីបើកវិញ។');
        }
        // One message for an unknown ID and a wrong password, so the form does not tell which IDs exist.
        if ($result !== StudentSignIn::OK) {
            throw new AttendanceRefused('credentials', 'Student ID or password is incorrect.', 'អត្តលេខនិស្សិត ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។');
        }

        return $student;
    }

    /** A linked ID on a new phone or browser: only after the lecturer enabled it, and then the link moves. */
    private function enabledOnNewPhone(AttendanceDevice $device, ?string $deviceLabel, ?string $phoneType, array $scan): string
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

        throw $this->refuseOtherPhone($session, $studentId, $period);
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
        $studentId = $this->listedNow($session, $device->student_code);

        $this->refuseUnpaid($session, $studentId);

        // The first scan of a browser is marked: a website cannot tell a phone from another browser on it, so the
        // lecturer and the office see where one phone may have been used for a friend. It never blocks the scan.
        $newBrowser = $device->is_new;
        $device->update(['last_used_at' => now(), 'is_new' => false]);

        $period = $this->clock->tick($session);

        return [...$this->record($session, $studentId, $period, $newBrowser), 'session' => $session, 'period' => $period];
    }

    /**
     * A phone linked to another ID. Refused, unless the lecturer enabled this student: then they are marked
     * for this session only, without linking the phone to them.
     *
     * @return array{record: AttendanceRecord, already: bool, session: AttendanceSession, period: int}|null
     */
    private function guestScan(string $studentCode, array $scan): ?array
    {
        if (empty($scan['session']) || empty($scan['qr'])) {
            return null;
        }
        $session = $this->openSession($scan['session'], $scan['qr']);
        $studentId = $this->listed($session, $studentCode);
        if ($studentId === null) {
            return null;
        }
        $this->refuseUnpaid($session, $studentId);

        $period = $this->clock->tick($session);
        if (! AttendanceRescan::query()->waiting($session->id, $period)->where('student_id', $studentId)->exists()) {
            $this->block($session, $studentId, $period, 'other_id');

            return null;
        }
        $result = $this->record($session, $studentId, $period, false);
        AttendanceScanBlock::query()->updateOrCreate($this->key($session, $studentId, $period), ['reason' => null, 'guest_at' => now()]);

        return [...$result, 'session' => $session, 'period' => $period];
    }

    /** Writes the mark of an accepted scan, and uses up the lecturer's permission if there is one. */
    private function record(AttendanceSession $session, int $studentId, int $period, bool $newBrowser): array
    {
        $key = $this->key($session, $studentId, $period);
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
        AttendanceScanBlock::query()->where($key)->update(['reason' => null]);
        if ($newBrowser && ! $record->new_browser) {
            $record->update(['new_browser' => true]); // already marked before this browser scanned
        }

        return ['record' => $record, 'already' => $already];
    }

    private function refuseUnpaid(AttendanceSession $session, int $studentId): void
    {
        if (! isset(UnpaidStudents::among([$studentId])[$studentId])) {
            return;
        }
        // Not a mark: kept apart for the office, which sees it as a red P.
        DB::table('attendance_blocked_scans')->insertOrIgnore([
            'attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $this->clock->tick($session), 'created_at' => now(),
        ]);
        throw new AttendanceRefused('unpaid', "You cannot check in yet. Please see the Registrar's Office.", 'អ្នកមិនទាន់អាចស្រង់វត្តមានបានទេ។ សូមទាក់ទងការិយាល័យសិក្សា។');
    }

    /** The refusal for a second phone, noted for the lecturer when the student is on this class list. */
    private function refuseOtherPhone(AttendanceSession $session, ?int $studentId, int $period): AttendanceRefused
    {
        if ($studentId !== null) {
            $this->refuseUnpaid($session, $studentId);
            $this->block($session, $studentId, $period, 'other_phone');
        }

        return $this->otherPhone();
    }

    private function block(AttendanceSession $session, int $studentId, int $period, string $reason): void
    {
        AttendanceScanBlock::query()->updateOrCreate($this->key($session, $studentId, $period), ['reason' => $reason]);
    }

    private function key(AttendanceSession $session, int $studentId, int $period): array
    {
        return ['attendance_session_id' => $session->id, 'student_id' => $studentId, 'period' => $period];
    }

    /** The open session of a QR code that is still current. */
    private function openSession(string $sessionCode, string $qrToken): AttendanceSession
    {
        $session = AttendanceSession::query()->with('attendanceClass')->where('code', $sessionCode)->first();
        // No class = the office deleted it while its QR code was still on the screen; a disabled one takes no scan.
        if (! $session?->attendanceClass || ! $session->isOpen() || $session->attendanceClass->disabled_at) {
            throw new AttendanceRefused('closed', 'This class is not taking attendance now.', 'ថ្នាក់នេះមិនកំពុងស្រង់វត្តមានទេឥឡូវនេះ។');
        }
        if (! $this->qr->isValid($session, $qrToken)) {
            throw new AttendanceRefused('expired', 'This QR code has expired. Scan the code on the screen again.', 'កូដ QR នេះផុតកំណត់ហើយ។ សូមស្កេនកូដនៅលើអេក្រង់ម្តងទៀត។');
        }

        return $session;
    }

    /** The student on the class list of a scan, or refused. */
    private function listedNow(AttendanceSession $session, string $studentCode): int
    {
        $studentId = $this->listed($session, $studentCode);
        if ($studentId === null) {
            // Moved to this class a moment ago: bring the list up to date and look once more.
            $this->roster->sync($session->attendanceClass);
            $studentId = $this->listed($session, $studentCode);
        }

        return $studentId ?? throw new AttendanceRefused('not_in_class', 'You are not on the list of this class. Ask your lecturer or the Registrar\'s Office.', 'អ្នកមិនមានឈ្មោះក្នុងបញ្ជីថ្នាក់នេះទេ។ សូមសួរសាស្ត្រាចារ្យ ឬការិយាល័យសិក្សា។');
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

    /** Does not say which ID the phone belongs to. */
    private function otherId(): AttendanceRefused
    {
        return new AttendanceRefused(
            'other_id',
            'This phone is linked to another student ID. Please ask your lecturer to enable you, then scan the QR code again.',
            'ទូរស័ព្ទនេះត្រូវបានភ្ជាប់ជាមួយអត្តលេខនិស្សិតផ្សេងរួចហើយ។ សូមសុំសាស្ត្រាចារ្យអនុញ្ញាតឱ្យ រួចស្កេនកូដ QR ម្តងទៀត។',
            423,
        );
    }

    private function otherPhone(): AttendanceRefused
    {
        return new AttendanceRefused(
            'other_phone',
            'Your student ID is linked to another phone or browser. Please ask your lecturer to enable you, then scan the QR code again.',
            'អត្តលេខរបស់អ្នកត្រូវបានភ្ជាប់ជាមួយទូរស័ព្ទ ឬកម្មវិធីរុករកផ្សេង។ សូមសុំសាស្ត្រាចារ្យអនុញ្ញាតឱ្យ រួចស្កេនកូដ QR ម្តងទៀត។',
            423,
        );
    }
}
