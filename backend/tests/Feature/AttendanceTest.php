<?php

namespace Tests\Feature;

use App\Http\Requests\StudentRequest;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\AbsenceRules;
use App\Services\Attendance\LecturerAccounts;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AttendanceTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $campus;

    private int $batch;

    private int $shift;

    protected function setUp(): void
    {
        parent::setUp();
        // Class at 08:00 Phnom Penh time = 01:00 UTC. "Now" is 07:55 local, before the class starts.
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-21 00:55:00', 'UTC'));
        Carbon::setTestNow(CarbonImmutable::getTestNow());

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->campus = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $this->batch = Batch::create(['code' => 'B24', 'name_en' => 'Batch 24'])->id;
        $this->shift = Shift::firstOrCreate(['code' => 'MOR'], ['name_en' => 'Morning'])->id;
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function student(string $status = 'active', array $attributes = []): Student
    {
        $student = Student::factory()->create(['campus_id' => $this->campus->id, 'batch_id' => $this->batch, 'shift_id' => $this->shift, ...$attributes]);
        $student->termRecords()->create(['year_level' => 2, 'semester' => 1, 'status' => $status]);

        return $student->refresh();
    }

    private function classPayload(array $overrides = []): array
    {
        return [
            'campus_id' => $this->campus->id, 'batch_id' => $this->batch, 'shift_id' => $this->shift,
            'year_level' => 2, 'semester' => 1, 'subject' => 'Database Systems', 'room' => 'A201',
            'weekdays' => [1], 'start_time' => '08:00', 'end_time' => '10:00',
            'periods_per_meeting' => 1, 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31', ...$overrides,
        ];
    }

    private function createClass(array $overrides = []): AttendanceClass
    {
        $id = $this->actingAs($this->admin)->postJson('/api/attendance/classes', $this->classPayload(['allow_clash' => true, ...$overrides]))->assertCreated()->json('data.id');

        return AttendanceClass::findOrFail($id);
    }

    /** Opens today's session and returns it with the token currently shown on screen. */
    private function openSession(AttendanceClass $class): array
    {
        $sessionId = $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/sessions")->assertOk()->json('data.id');
        $url = $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$sessionId}/qr")->assertOk()->json('data.url');
        parse_str((string) parse_url($url, PHP_URL_QUERY), $query);

        return [AttendanceSession::findOrFail($sessionId), $query['t']];
    }

    private function signIn(Student $student, ?string $phone = null)
    {
        // No token = another phone: the key of the last one must not be sent along.
        return $this->flushHeaders()->withHeaders($phone ? ['Authorization' => "Bearer {$phone}"] : [])
            ->postJson('/api/public/attendance/sign-in', ['student_code' => $student->student_code, 'password' => '123']);
    }

    private function scan(string $phone, AttendanceSession $session, string $token)
    {
        return $this->withHeaders(['Authorization' => "Bearer {$phone}"])->postJson('/api/public/attendance/scan', [
            'session' => $session->code, 'token' => $token,
        ]);
    }

    public function test_class_list_is_filled_with_the_active_students_of_the_class(): void
    {
        $active = $this->student('active');
        $unpaid = $this->student('unpaid');      // Unpaid is still Active
        $this->student('dropout');                // dropped: not on the list
        $this->student('retake_subject');         // not an Active status
        $other = Batch::create(['code' => 'B25', 'name_en' => 'Batch 25'])->id;
        $this->student('active', ['batch_id' => $other]); // another batch

        $class = $this->createClass();

        $this->assertEqualsCanonicalizing([$active->id, $unpaid->id], $class->students()->pluck('students.id')->all());

        // Filling again adds only newcomers.
        $newcomer = $this->student('re_enrolled');
        $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/fill")->assertOk()->assertJsonPath('added', 1);
        $this->assertTrue($class->students()->whereKey($newcomer->id)->exists());
    }

    public function test_a_qr_code_outside_the_class_time_needs_the_reason(): void
    {
        $class = $this->createClass(['start_time' => '17:30', 'end_time' => '20:30']); // now 07:55
        $open = fn (array $day = []) => $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/sessions", $day);

        $open()->assertJsonValidationErrors('kind');
        $open(['kind' => 'time_change'])->assertJsonValidationErrors('kind_note');
        $open(['kind' => 'time_change', 'kind_note' => 'Moved to the morning'])->assertOk()->assertJsonPath('data.kind_note', 'Moved to the morning');
        $open()->assertOk(); // answered once
    }

    public function test_a_lecturer_marks_only_the_session_they_chose_while_the_class_is_open(): void
    {
        $student = $this->student();
        $lecturer = Lecturer::create(['code' => 'L001', 'name_en' => 'SOK DARA', 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);
        $class = $this->createClass(['lecturer_id' => $lecturer->id, 'periods_per_meeting' => 2]);
        $this->actingAs(User::findOrFail($lecturer->refresh()->user_id));
        $id = $this->postJson("/api/attendance/classes/{$class->id}/sessions")->assertOk()->json('data.id');
        $mark = fn (?int $period) => $this->putJson("/api/attendance/sessions/{$id}/students/{$student->id}", ['status' => 'present', 'period' => $period]);

        $mark(1)->assertOk();
        $mark(2)->assertForbidden();
        $mark(null)->assertForbidden();
        $this->putJson("/api/attendance/sessions/{$id}/period", ['period' => 2])->assertOk();
        $mark(2)->assertOk();
        $mark(1)->assertForbidden();
        $this->postJson("/api/attendance/sessions/{$id}/close")->assertOk();
        $mark(1)->assertOk(); // closed: both again, e.g. for a sick letter
    }

    public function test_transferred_students_are_added_by_hand_only(): void
    {
        $this->student('transferred');
        $this->assertSame(0, $this->createClass()->students()->count());
    }

    public function test_an_unpaid_student_cannot_scan_and_only_the_office_sees_the_attempt(): void
    {
        $unpaid = $this->student('unpaid');
        $paid = $this->student();
        $lecturer = Lecturer::create(['code' => 'L001', 'name_en' => 'SOK DARA', 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);
        $user = User::findOrFail($lecturer->refresh()->user_id);
        $class = $this->createClass(['lecturer_id' => $lecturer->id]);
        [$session, $token] = $this->openSession($class);

        $phone = $this->signIn($unpaid)->assertOk()->json('data.token');
        $this->scan($phone, $session, $token)->assertStatus(422)->assertJsonPath('reason', 'unpaid');
        $this->scan($phone, $session, $token)->assertStatus(422); // scanning again records it once
        $this->assertDatabaseCount('attendance_blocked_scans', 1);
        $this->assertDatabaseCount('attendance_records', 0);
        $this->flushHeaders()->withHeader('Origin', 'http://localhost:3000');

        $row = fn (array $data) => collect($data['students'])->firstWhere('student_code', $unpaid->student_code);
        $mine = $row($this->actingAs($user)->getJson("/api/attendance/sessions/{$session->id}")->assertOk()->json('data'));
        $this->assertTrue($mine['see_office']);
        $this->assertArrayNotHasKey('blocked', $mine);
        $this->assertArrayNotHasKey('blocked', $row($this->getJson("/api/attendance/classes/{$class->id}")->assertOk()->json('data')));

        // The lecturer can change nothing for this student.
        $this->putJson("/api/attendance/sessions/{$session->id}/students/{$unpaid->id}", ['status' => 'present'])->assertForbidden();
        $this->putJson("/api/attendance/sessions/{$session->id}/students/{$unpaid->id}/rescan", ['allow' => true])->assertForbidden();
        $this->putJson("/api/attendance/classes/{$class->id}/grades/{$unpaid->id}", ['midterm' => 10])->assertForbidden();
        $this->putJson("/api/attendance/classes/{$class->id}/students/{$unpaid->id}/remark", ['remark' => 'x'])->assertForbidden();

        // Closing gives U to the student who did not scan, but nothing at all to the Unpaid one.
        $this->postJson("/api/attendance/sessions/{$session->id}/close")->assertOk();
        $this->assertSame([$paid->id], AttendanceRecord::query()->pluck('student_id')->all());

        $office = $row($this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}")->assertOk()->json('data'));
        $this->assertSame([1], $office['blocked']);
    }

    public function test_student_scans_present_then_late_and_closing_marks_the_rest_unexcused(): void
    {
        $first = $this->student();
        $second = $this->student();
        $missing = $this->student();
        $class = $this->createClass();
        [$session, $token] = $this->openSession($class);

        // First sign-in links this phone to the student ID.
        $phone = $this->signIn($first)->assertOk()->json('data.token');
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.status', 'present')->assertJsonPath('data.already', false);
        // Scanning again changes nothing.
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.status', 'present')->assertJsonPath('data.already', true);

        // 16 minutes after the QR code was first shown (07:55): late, whatever the class start time says.
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-21 01:11:00', 'UTC'));
        Carbon::setTestNow(CarbonImmutable::getTestNow());
        $token = $this->openSession($class)[1];
        $phone2 = $this->signIn($second)->assertOk()->json('data.token');
        $this->scan($phone2, $session, $token)->assertOk()->assertJsonPath('data.status', 'late');

        $this->actingAs($this->admin)->postJson("/api/attendance/sessions/{$session->id}/close")->assertOk()
            ->assertJsonPath('data.is_open', false)
            ->assertJsonPath('data.totals.present', 1)
            ->assertJsonPath('data.totals.late', 1)
            ->assertJsonPath('data.totals.unexcused', 1)
            ->assertJsonPath('data.totals.not_scanned', 0);

        // Closed: no more scans.
        $this->scan($phone, $session, $token)->assertStatus(422)->assertJsonPath('reason', 'closed');

        // The lecturer corrects a mark: the student with no scan had a letter.
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$missing->id}", ['status' => 'excused', 'note' => 'Sick letter'])->assertOk()
            ->assertJsonPath('data.totals.excused', 1)
            ->assertJsonPath('data.totals.unexcused', 0);
        // The close-time U is now the lecturer's mark, so the screen shows "set by", not "no scan".
        $this->assertDatabaseHas('attendance_records', ['attendance_session_id' => $session->id, 'student_id' => $missing->id, 'status' => 'excused', 'source' => 'manual', 'changed_by' => $this->admin->id]);
    }

    public function test_an_old_qr_code_is_refused(): void
    {
        $student = $this->student();
        $class = $this->createClass();
        [$session, $token] = $this->openSession($class);
        $phone = $this->signIn($student)->json('data.token');

        $this->scan($phone, $session, 'not-a-real-token')->assertStatus(422)->assertJsonPath('reason', 'expired');

        // A photo of the code sent to a friend: two minutes later it no longer works.
        CarbonImmutable::setTestNow(CarbonImmutable::getTestNow()->addMinutes(2));
        Carbon::setTestNow(CarbonImmutable::getTestNow());
        $this->scan($phone, $session, $token)->assertStatus(422)->assertJsonPath('reason', 'expired');

        // The code shown a moment ago (slow phone) still works.
        [, $fresh] = $this->openSession($class);
        CarbonImmutable::setTestNow(CarbonImmutable::getTestNow()->addSeconds(30));
        Carbon::setTestNow(CarbonImmutable::getTestNow());
        $this->scan($phone, $session, $fresh)->assertOk();
    }

    public function test_one_phone_per_student_id_until_the_registrar_removes_the_link(): void
    {
        $student = $this->student();
        $class = $this->createClass();
        [$session, $token] = $this->openSession($class);

        $phone = $this->signIn($student)->assertOk()->json('data.token');
        // Same ID on a friend's phone (no token, or another token): refused.
        $this->signIn($student)->assertStatus(423)->assertJsonPath('reason', 'other_phone');
        $this->signIn($student, 'friends-phone-token')->assertStatus(423);
        // Own phone signs in again fine.
        $this->signIn($student, $phone)->assertOk()->assertJsonPath('data.token', $phone);

        // Wrong password, unknown phone at scan time.
        $this->postJson('/api/public/attendance/sign-in', ['student_code' => $student->student_code, 'password' => 'nope'])->assertStatus(422)->assertJsonPath('reason', 'credentials');
        $this->scan('unknown', $session, $token)->assertStatus(401)->assertJsonPath('reason', 'signed_out');

        // New phone: the registrar removes the link, the next phone becomes theirs and the old one stops.
        $this->actingAs($this->admin)->deleteJson("/api/attendance/devices/{$student->student_code}")->assertNoContent();
        $newPhone = $this->signIn($student)->assertOk()->json('data.token');
        $this->assertNotSame($phone, $newPhone);
        $this->scan($phone, $session, $token)->assertStatus(401);
        $this->scan($newPhone, $session, $token)->assertOk();
    }

    public function test_a_student_checks_in_with_the_id_only_and_scans_as_often_as_they_wish(): void
    {
        $student = $this->student();
        $stranger = Student::factory()->create();
        $class = $this->createClass();
        [$session, $qr] = $this->openSession($class);
        $signIn = fn (string $code, array $scan) => $this->flushHeaders()->postJson('/api/public/attendance/sign-in', ['student_code' => $code, ...$scan]);

        // Without the current QR code there is no sign-in without a password.
        $signIn($student->student_code, [])->assertStatus(422)->assertJsonValidationErrors('password');
        $signIn($student->student_code, ['session' => $session->code, 'token' => 'old'])->assertStatus(422)->assertJsonPath('reason', 'expired');
        $signIn($stranger->student_code, ['session' => $session->code, 'token' => $qr])->assertStatus(422)->assertJsonPath('reason', 'not_in_class');

        $phone = $signIn($student->student_code, ['session' => $session->code, 'token' => $qr])->assertOk()->json('data.token');
        for ($i = 0; $i < 6; $i++) {
            $this->scan($phone, $session, $qr)->assertOk()->assertJsonPath('data.status', 'present');
        }
        $this->assertDatabaseCount('attendance_records', 1);
    }

    public function test_the_lecturer_enables_another_phone_or_another_students_phone(): void
    {
        $owner = $this->student(attributes: ['name_en' => 'AAA']);
        $friend = $this->student(attributes: ['name_en' => 'BBB']);
        $class = $this->createClass();
        [$session, $qr] = $this->openSession($class);
        $phone = $this->signIn($owner)->json('data.token');
        $friendSignIn = fn (?string $token) => $this->flushHeaders()->withHeaders($token ? ['Authorization' => "Bearer {$token}"] : [])
            ->postJson('/api/public/attendance/sign-in', ['student_code' => $friend->student_code, 'password' => '123', 'session' => $session->code, 'token' => $qr]);
        $row = fn () => $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}")->assertOk()->json('data.students.1');
        $unlock = fn () => $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$friend->id}/rescan", ['allow' => true])->assertOk();

        $friendSignIn($phone)->assertStatus(423)->assertJsonPath('reason', 'other_id');
        $this->assertSame('other_id', $row()['block']);
        $unlock();
        $friendSignIn($phone)->assertOk()->assertJsonPath('data.checked_in.status', 'present')->assertJsonMissingPath('data.token');
        $this->assertNull($row()['block']);
        $this->assertSame([1], $row()['other_phone_periods']);
        $this->assertDatabaseMissing('attendance_devices', ['student_code' => $friend->student_code]);
        // Once only, and the phone still belongs to its owner.
        $friendSignIn($phone)->assertStatus(423);
        $this->scan($phone, $session, $qr)->assertOk();

        // The friend's ID on a second phone, after it was linked to a first one.
        $this->actingAs($this->admin)->deleteJson("/api/attendance/devices/{$owner->student_code}")->assertNoContent();
        $first = $friendSignIn(null)->assertOk()->json('data.token');
        $friendSignIn(null)->assertStatus(423)->assertJsonPath('reason', 'other_phone');
        $this->assertSame('other_phone', $row()['block']);
        $unlock();
        $second = $friendSignIn(null)->assertOk()->json('data.token');
        $this->scan($second, $session, $qr)->assertOk();
        $this->scan($first, $session, $qr)->assertStatus(401); // one ID, one phone
    }

    public function test_the_office_adds_a_student_who_is_not_in_the_main_list(): void
    {
        $listed = $this->student();
        $class = $this->createClass();
        $url = "/api/attendance/classes/{$class->id}/students/unlisted";
        $input = ['student_code' => '0001234', 'name_en' => 'OLD STUDENT', 'gender' => 'F', 'major_id' => $listed->major_id];

        $this->actingAs($this->admin)->postJson($url, [...$input, 'student_code' => $listed->student_code])->assertStatus(422)->assertJsonValidationErrors('student_code');
        $this->postJson($url, $input)->assertOk()->assertJsonPath('added', 1);
        $this->postJson($url, $input)->assertStatus(422); // already on the list

        // In the class, and nowhere else.
        $this->assertSame(1, Student::count());
        [$session, $qr] = $this->openSession($class);
        $phone = $this->flushHeaders()->postJson('/api/public/attendance/sign-in', ['student_code' => '0001234', 'session' => $session->code, 'token' => $qr])->assertOk()->json('data.token');
        $this->scan($phone, $session, $qr)->assertOk()->assertJsonPath('data.status', 'present')->assertJsonPath('data.student.name_en', 'OLD STUDENT');
        $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}")->assertOk()->assertJsonPath('data.totals.students', 2);

        // The real record can still be registered later with the same ID, major and batch.
        Student::factory()->create(['student_code' => '0001234', 'major_id' => $listed->major_id, 'batch_id' => $class->batch_id]);
        $this->assertSame(2, Student::count());
    }

    public function test_one_phone_cannot_sign_in_with_a_second_student_id(): void
    {
        $student = $this->student();
        $friend = $this->student();
        $first = $this->signIn($student)->assertOk();
        $phone = $first->json('data.token');
        $cookie = $first->getCookie('attendance_phone', false);
        $this->assertSame($phone, $cookie->getValue());
        $this->assertTrue($cookie->isHttpOnly());

        // Signed out on the page: only the cookie is left. The friend's ID is refused, without saying whose phone it is.
        $this->withCredentials()->withUnencryptedCookie('attendance_phone', $phone);
        $refused = $this->signIn($friend)->assertStatus(423)->assertJsonPath('reason', 'other_id');
        $this->assertStringNotContainsString($student->student_code, $refused->getContent());
        $this->assertDatabaseMissing('attendance_devices', ['student_code' => $friend->student_code]);
        // Also with the page's token, and the owner can always come back.
        $this->signIn($friend, $phone)->assertStatus(423)->assertJsonPath('reason', 'other_id');
        $this->signIn($student)->assertOk()->assertJsonPath('data.token', $phone);

        // The registrar unlinks the first ID: the phone is free again.
        $this->actingAs($this->admin)->deleteJson("/api/attendance/devices/{$student->student_code}")->assertNoContent();
        $this->signIn($friend)->assertOk();
    }

    public function test_a_new_phone_or_browser_waits_for_the_lecturer_in_every_session(): void
    {
        $student = $this->student();
        $class = $this->createClass(['periods_per_meeting' => 2]);
        [$session, $qr] = $this->openSession($class);
        // Every request comes from a new, empty browser of the same kind of phone: no token and no cookie.
        $signIn = fn (string $qr) => $this->flushHeaders()->withHeaders(['User-Agent' => 'iPhone'])
            ->postJson('/api/public/attendance/sign-in', ['student_code' => $student->student_code, 'phone_type' => '390@3', 'session' => $session->code, 'token' => $qr]);

        $first = $signIn($qr)->assertOk()->json('data.token');
        $this->scan($first, $session, $qr)->assertOk();
        $signIn($qr)->assertStatus(423)->assertJsonPath('reason', 'other_phone');

        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/period", ['period' => 2])->assertOk();
        $qr = $this->openSession($class)[1];
        $signIn($qr)->assertStatus(423)->assertJsonPath('reason', 'other_phone');
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$student->id}/rescan", ['allow' => true])->assertOk();
        $second = $signIn($qr)->assertOk()->json('data.token');
        $this->scan($second, $session, $qr)->assertOk()->assertJsonPath('data.period', 2)->assertJsonPath('data.status', 'present');
        $this->scan($first, $session, $qr)->assertStatus(401);
    }

    public function test_the_first_scan_of_a_browser_is_marked_for_the_lecturer(): void
    {
        $student = $this->student();
        $class = $this->createClass(['periods_per_meeting' => 2]);
        [$session, $qr] = $this->openSession($class);
        $marked = fn () => $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}")->assertOk()->json('data.students.0.new_browser');

        $phone = $this->signIn($student)->json('data.token');
        $this->assertSame([], $marked()); // signed in is not a scan
        $this->scan($phone, $session, $qr)->assertOk()->assertJsonMissing(['new_browser' => true]);
        $this->assertSame([1], $marked());

        // The same browser in session 2 is known.
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/period", ['period' => 2])->assertOk();
        $qr = $this->openSession($class)[1];
        $this->scan($phone, $session, $qr)->assertOk();
        $this->assertSame([1], $marked());

        // The office removes the link and another browser scans the same session.
        $this->actingAs($this->admin)->deleteJson("/api/attendance/devices/{$student->student_code}")->assertNoContent();
        $other = $this->signIn($student)->json('data.token');
        $this->scan($other, $session, $qr)->assertOk()->assertJsonPath('data.already', true);
        $this->assertSame([1, 2], $marked());
    }

    public function test_a_student_is_allowed_to_scan_one_more_time(): void
    {
        $student = $this->student();
        $class = $this->createClass();
        [$session, $qr] = $this->openSession($class);
        $phone = $this->signIn($student)->json('data.token');
        $this->scan($phone, $session, $qr)->assertOk();
        $this->scan($phone, $session, $qr)->assertOk()->assertJsonPath('data.already', true);
        $allow = fn (bool $allow = true) => $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$student->id}/rescan", ['allow' => $allow]);
        // Another kind of phone, with none of the tokens of the first.
        $other = fn (string $qr) => $this->flushHeaders()->withHeaders(['User-Agent' => 'Android'])
            ->postJson('/api/public/attendance/sign-in', ['student_code' => $student->student_code, 'password' => '123', 'phone_type' => '412@2.6', 'session' => $session->code, 'token' => $qr]);

        // Allowed and taken back.
        $allow()->assertOk()->assertJsonPath('data.students.0.can_rescan', true)->assertJsonPath('data.students.0.status', 'present');
        $allow(false)->assertOk()->assertJsonPath('data.students.0.can_rescan', false);
        $other($qr)->assertStatus(423)->assertJsonPath('reason', 'other_phone');

        // Allowed: another phone signs in and scans once. It is late by now, but Present stays Present.
        $allow()->assertOk();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-21 01:11:00', 'UTC'));
        Carbon::setTestNow(CarbonImmutable::getTestNow());
        $qr = $this->openSession($class)[1];
        $second = $other($qr)->assertOk()->json('data.token');
        $this->scan($second, $session, $qr)->assertOk()->assertJsonPath('data.already', false)->assertJsonPath('data.status', 'present');
        $this->scan($second, $session, $qr)->assertOk()->assertJsonPath('data.already', true);
        $this->scan($phone, $session, $qr)->assertStatus(401);
        $this->assertDatabaseCount('attendance_records', 1);
        $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}")
            ->assertJsonPath('data.students.0.can_rescan', false)->assertJsonPath('data.students.0.new_browser', [1]);

        // A mark of U is replaced by the scan.
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$student->id}", ['status' => 'unexcused'])->assertOk();
        $this->scan($second, $session, $qr)->assertOk()->assertJsonPath('data.status', 'unexcused');
        $allow()->assertOk();
        $this->scan($second, $session, $qr)->assertOk()->assertJsonPath('data.status', 'late');

        // Not in a closed session, nor for a student of another class.
        $stranger = $this->student('active', ['batch_id' => Batch::create(['code' => 'B25', 'name_en' => 'Batch 25'])->id]);
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$stranger->id}/rescan", ['allow' => true])->assertStatus(422);
        $this->actingAs($this->admin)->postJson("/api/attendance/sessions/{$session->id}/close")->assertOk();
        $allow()->assertStatus(422);
    }

    public function test_a_student_not_on_the_class_list_cannot_scan(): void
    {
        $outsider = $this->student('active', ['batch_id' => Batch::create(['code' => 'B26', 'name_en' => 'Batch 26'])->id]);
        $this->student();
        [$session, $token] = $this->openSession($this->createClass());

        $phone = $this->signIn($outsider)->json('data.token');
        $this->scan($phone, $session, $token)->assertStatus(422)->assertJsonPath('reason', 'not_in_class');
    }

    public function test_lecturers_see_only_their_own_classes_and_cannot_set_up_classes(): void
    {
        $role = Role::where('name', 'Lecturer')->firstOrFail();
        $user = User::factory()->create(['is_active' => true]);
        $user->roles()->attach($role->id);
        $mine = Lecturer::create(['code' => 'L1', 'name_en' => 'Dr. Mine', 'user_id' => $user->id]);
        $other = Lecturer::create(['code' => 'L2', 'name_en' => 'Dr. Other']);

        $this->student();
        $myClass = $this->createClass(['lecturer_id' => $mine->id]);
        $otherClass = $this->createClass(['lecturer_id' => $other->id, 'subject' => 'Networks']);

        $this->actingAs($user)->getJson('/api/attendance/classes')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $myClass->id);
        $this->actingAs($user)->getJson("/api/attendance/classes/{$otherClass->id}")->assertNotFound();
        $this->actingAs($user)->postJson("/api/attendance/classes/{$otherClass->id}/sessions")->assertNotFound();
        $this->actingAs($user)->postJson("/api/attendance/classes/{$myClass->id}/sessions")->assertOk();
        $otherSession = $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$otherClass->id}/sessions")->assertOk()->json('data.id');
        $this->actingAs($user)->putJson("/api/attendance/sessions/{$otherSession}/period", ['period' => 1])->assertNotFound();
        $this->actingAs($user)->postJson('/api/attendance/classes', $this->classPayload())->assertForbidden();
        $this->actingAs($user)->getJson('/api/attendance/settings')->assertForbidden();

        // Without the attendance permission at all.
        $nobody = User::factory()->create(['is_active' => true]);
        $this->actingAs($nobody)->getJson('/api/attendance/classes')->assertForbidden();
        $this->app['auth']->forgetGuards();
        $this->getJson('/api/attendance/classes')->assertUnauthorized();
    }

    public function test_summary_and_today_filter_cover_only_the_classes_the_user_may_see(): void
    {
        $role = Role::where('name', 'Lecturer')->firstOrFail();
        $user = User::factory()->create(['is_active' => true]);
        $user->roles()->attach($role->id);
        $mine = Lecturer::create(['code' => 'L1', 'name_en' => 'Dr. Mine', 'user_id' => $user->id]);

        // "Now" is Monday 2026-12-21. The same student is on every list.
        $this->student();
        $monday = $this->createClass(['lecturer_id' => $mine->id]);
        $this->createClass(['subject' => 'Tuesday only', 'weekdays' => [2]]);
        $this->createClass(['subject' => 'Term over', 'ends_on' => '2026-12-20']);
        $makeup = $this->createClass(['subject' => 'Make-up', 'ends_on' => '2026-12-18', 'makeup_starts_on' => '2026-12-19', 'makeup_ends_on' => '2026-12-31']);
        $moved = $this->createClass(['subject' => 'Moved lesson', 'weekdays' => [5]]);
        $sessionId = $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$moved->id}/sessions", ['kind' => 'makeup', 'kind_note' => 'Holiday'])->assertOk()->json('data.id');
        $monday->sessions()->create(['date' => '2026-12-16', 'starts_at' => now()->subDays(5), 'ends_at' => now()->subDays(5), 'opened_at' => now()->subDays(5), 'code' => 'forgotten001', 'secret' => str_repeat('a', 64)]);

        $rows = collect($this->actingAs($this->admin)->getJson('/api/attendance/classes?today=1')->assertOk()->json('data'))->keyBy('id');
        $this->assertEqualsCanonicalizing([$monday->id, $makeup->id, $moved->id], $rows->keys()->all());
        $this->assertSame(['id' => $sessionId, 'is_open' => true], $rows[$moved->id]['today_session']);
        $this->assertNull($rows[$monday->id]['today_session']); // last week's session is not today's

        $this->actingAs($this->admin)->getJson('/api/attendance/summary')->assertOk()
            ->assertExactJson(['data' => ['date' => '2026-12-21', 'classes' => 5, 'students' => 1, 'today' => 3, 'open_today' => 1, 'open_earlier' => 1]]);
        $this->actingAs($user)->getJson('/api/attendance/summary')->assertOk()
            ->assertExactJson(['data' => ['date' => '2026-12-21', 'classes' => 1, 'students' => 1, 'today' => 1, 'open_today' => 0, 'open_earlier' => 1]]);

        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson('/api/attendance/summary')->assertForbidden();
    }

    private function at(string $utc): void
    {
        CarbonImmutable::setTestNow(CarbonImmutable::parse($utc, 'UTC'));
        Carbon::setTestNow(CarbonImmutable::getTestNow());
    }

    public function test_each_session_of_the_day_is_scanned_on_its_own_and_late_counts_from_its_qr_code(): void
    {
        $student = $this->student();
        $late = $this->student();
        $class = $this->createClass(['start_time' => '08:00', 'end_time' => '11:00', 'periods_per_meeting' => 2]);
        [$session, $token] = $this->openSession($class); // 07:55
        $phone = $this->signIn($student)->json('data.token');
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.status', 'present')->assertJsonPath('data.period', 1);
        $this->assertSame(1, $session->records()->count()); // the second session is not given away

        // 09:35, long after the first 90 minutes: still session 1, because the lecturer did not change it.
        $this->at('2026-12-21 02:35:00');
        $token = $this->openSession($class)[1];
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.period', 1)->assertJsonPath('data.already', true);
        // Now the lecturer does: Late counts from 09:35.
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/period", ['period' => 2])->assertOk();
        $token = $this->openSession($class)[1];
        $this->at('2026-12-21 02:50:00'); // exactly 15 minutes: still present
        $token = $this->openSession($class)[1];
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.status', 'present')->assertJsonPath('data.period', 2)->assertJsonPath('data.already', false);
        $this->scan($phone, $session, $token)->assertJsonPath('data.today.0.status', 'present')->assertJsonPath('data.today.1.status', 'present');
        $this->at('2026-12-21 02:51:00');
        $token = $this->openSession($class)[1];
        $this->scan($this->signIn($late)->json('data.token'), $session, $token)->assertOk()->assertJsonPath('data.status', 'late');

        $this->actingAs($this->admin)->postJson("/api/attendance/sessions/{$session->id}/close")->assertOk();
        $rows = collect($this->actingAs($this->admin)->getJson("/api/attendance/classes/{$class->id}")->json('data.students'))->keyBy('id');
        $this->assertSame([['present', 'present']], $rows[$student->id]['marks']);
        $this->assertSame([['unexcused', 'late']], $rows[$late->id]['marks']);

        // The lecturer changes one session only.
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/students/{$late->id}", ['status' => 'excused', 'period' => 1])->assertOk();
        $this->assertDatabaseHas('attendance_records', ['student_id' => $late->id, 'period' => 1, 'status' => 'excused']);
        $this->assertDatabaseHas('attendance_records', ['student_id' => $late->id, 'period' => 2, 'status' => 'late']);
    }

    public function test_the_lecturer_picks_the_session_without_waiting(): void
    {
        $student = $this->student();
        $away = $this->student();
        $class = $this->createClass(['start_time' => '08:00', 'end_time' => '11:00', 'periods_per_meeting' => 2]);
        [$session, $token] = $this->openSession($class); // 07:55
        $phone = $this->signIn($student)->json('data.token');
        $pick = fn (int $period) => $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$session->id}/period", ['period' => $period]);

        // A wrong tap on Session 2 and back: nobody scanned there, so it does not count as held.
        $pick(2)->assertOk()->assertJsonPath('data.period', 2)->assertJsonPath('data.started', [2]);
        $pick(1)->assertOk()->assertJsonPath('data.started', [1]);
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.period', 1);

        // 20 minutes later, long before the 90 are over: session 2, with its own 15 minutes before Late.
        $this->at('2026-12-21 01:15:00');
        $sessionOneCode = $this->openSession($class)[1];
        $pick(2)->assertOk()->assertJsonPath('data.started', [1, 2]);
        // The code of session 1 does not count for session 2: the student must scan the new one.
        $this->scan($phone, $session, $sessionOneCode)->assertStatus(422)->assertJsonPath('reason', 'expired');
        $token = $this->openSession($class)[1];
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.period', 2)->assertJsonPath('data.status', 'present')->assertJsonPath('data.already', false);

        // The choice stays, however late it gets.
        $pick(1)->assertOk();
        $this->at('2026-12-21 03:30:00');
        $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}/qr")->assertOk()->assertJsonPath('data.period', 1);

        $pick(3)->assertStatus(422);
        $marks = collect($this->actingAs($this->admin)->postJson("/api/attendance/sessions/{$session->id}/close")->assertOk()->json('data.students'))->pluck('marks', 'student_id');
        $this->assertSame(['present', 'present'], $marks[$student->id]);
        $this->assertSame(['unexcused', 'unexcused'], $marks[$away->id]);
        $pick(2)->assertStatus(422); // closed
    }

    public function test_closing_before_the_second_session_does_not_mark_it_absent(): void
    {
        $this->student();
        $class = $this->createClass(['end_time' => '11:00', 'periods_per_meeting' => 2]);
        [$session] = $this->openSession($class);
        $this->actingAs($this->admin)->postJson("/api/attendance/sessions/{$session->id}/close")->assertOk()->assertJsonPath('data.students.0.marks', ['unexcused', null]);
    }

    public function test_a_forgotten_day_is_marked_by_hand_and_a_new_student_counts_from_the_day_they_join(): void
    {
        $old = $this->student();
        $class = $this->createClass(['periods_per_meeting' => 2]);
        $this->openSession($class);
        $new = $this->student(); // appears in the main list after the first class day opened
        $this->actingAs($this->admin)->getJson("/api/attendance/classes/{$class->id}")->assertOk()->assertJsonCount(2, 'data.students');

        $id = $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/sessions/by-hand", ['date' => '2026-12-14'])->assertOk()
            ->assertJsonPath('data.is_open', false)->json('data.id');
        $this->actingAs($this->admin)->putJson("/api/attendance/sessions/{$id}/rest", ['status' => 'present'])->assertOk();
        $this->assertSame(2, AttendanceSession::find($id)->records()->where('student_id', $old->id)->count());
        $this->assertSame(0, AttendanceSession::find($id)->records()->where('student_id', $new->id)->count());

        $byHand = fn (string $date) => $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/sessions/by-hand", ['date' => $date]);
        $byHand('2026-12-22')->assertStatus(422); // tomorrow
        $byHand('2026-11-30')->assertStatus(422); // before the term
    }

    public function test_the_class_list_follows_the_main_list(): void
    {
        $moves = $this->student();
        $drops = $this->student();
        $stays = $this->student();
        $class = $this->createClass();
        $this->giveMarks($class, $moves, ['present']);
        $evening = Shift::firstOrCreate(['code' => 'EVE'], ['name_en' => 'Evening'])->id;
        $moves->update(['shift_id' => $evening]);
        $drops->termRecords()->update(['status' => 'dropout']);
        $hand = $this->student('active', ['shift_id' => $evening]);
        $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/students", ['student_code' => $hand->student_code])->assertOk();

        $data = $this->actingAs($this->admin)->getJson("/api/attendance/classes/{$class->id}")->assertOk()->json('data');
        $this->assertEqualsCanonicalizing([$stays->id, $hand->id], array_column($data['students'], 'id'));
        $this->assertEqualsCanonicalizing([$moves->id, $drops->id], array_column($data['left'], 'id'));
        $this->assertDatabaseHas('attendance_records', ['student_id' => $moves->id, 'status' => 'present']); // marks kept

        // Back again: on the list again, once.
        $moves->update(['shift_id' => $this->shift]);
        $this->assertCount(3, $this->getJson("/api/attendance/classes/{$class->id}")->json('data.students'));

        // Removed by hand: the automatic update does not bring them back.
        $this->deleteJson("/api/attendance/classes/{$class->id}/students/{$stays->id}")->assertOk();
        $this->assertNotContains($stays->id, array_column($this->getJson("/api/attendance/classes/{$class->id}")->json('data.students'), 'id'));

        // The batch moves to semester 2 before the term is over: the class keeps its students.
        $moves->termRecords()->create(['year_level' => 2, 'semester' => 2, 'status' => 'active']);
        $moves->forceFill(['current_year_level' => 2, 'current_semester' => 2])->save();
        $this->assertContains($moves->id, array_column($this->getJson("/api/attendance/classes/{$class->id}")->json('data.students'), 'id'));
    }

    public function test_score_and_absence_alerts_follow_the_registrar_sheet(): void
    {
        $student = $this->student();
        $class = $this->createClass(['weekdays' => [6], 'periods_per_meeting' => 2]);

        // As on the sample sheet: 4 days held (8 periods), P P P P P P E E = 8.75 out of 10.
        $this->giveMarks($class, $student, ['present', 'present', 'present', 'present', 'present', 'present', 'excused', 'excused']);
        $row = $this->actingAs($this->admin)->getJson("/api/attendance/classes/{$class->id}")->json('data.students.0');
        $this->assertEquals(8.75, $row['score']);
        $this->assertSame(2, $row['absences']);
        $this->assertNull($row['alert']);

        // Absences = E + U: 6 = warning, 13 = 2nd supplementary exam, 16 = retake the course.
        foreach ([[6, 'warning'], [9, 'warning'], [10, 'second_warning'], [12, 'second_warning'], [13, 'supplementary_exam'], [16, 'retake_course']] as [$absences, $key]) {
            AttendanceSession::query()->where('attendance_class_id', $class->id)->delete();
            $this->giveMarks($class, $student, [...array_fill(0, $absences - 1, 'unexcused'), 'excused', 'late', 'present']);
            $row = $this->actingAs($this->admin)->getJson("/api/attendance/classes/{$class->id}")->json('data.students.0');
            $this->assertSame($absences, $row['absences']);
            $this->assertSame($key, $row['alert']['key']);
        }
        // P = +1, E = +0.5, U = -1, every 3 L = -1 (1 or 2 L lose nothing); never below 0.
        $score = fn (int $p, int $l, int $e, int $u) => AbsenceRules::score(['present' => $p, 'late' => $l, 'excused' => $e, 'unexcused' => $u]);
        $this->assertSame([5.56, 0.0, 10.0, 9.0, null], [$score(7, 0, 0, 2), $score(5, 0, 0, 6), $score(8, 2, 0, 0), $score(7, 3, 0, 0), $score(0, 0, 0, 0)]);

        // One short of the first rule: no alert.
        AttendanceSession::query()->where('attendance_class_id', $class->id)->delete();
        $this->giveMarks($class, $student, array_fill(0, 5, 'unexcused'));
        $this->assertNull($this->actingAs($this->admin)->getJson("/api/attendance/classes/{$class->id}")->json('data.students.0.alert'));
    }

    public function test_attendance_sheet_exports_like_the_registrar_sheet(): void
    {
        $student = $this->student('active', ['name_en' => 'Sok Dara']);
        $class = $this->createClass(['weekdays' => [6], 'periods_per_meeting' => 2, 'makeup_starts_on' => '2027-04-05', 'makeup_ends_on' => '2027-04-20']);
        $this->giveMarks($class, $student, ['present', 'late', 'excused', 'unexcused']);
        $this->actingAs($this->admin)->putJson("/api/attendance/classes/{$class->id}/students/{$student->id}/remark", ['remark' => 'STOPPED'])->assertOk()
            ->assertJsonPath('data.students.0.remark', 'STOPPED');

        $response = $this->actingAs($this->admin)->get("/api/attendance/classes/{$class->id}/export")->assertOk()->assertDownload();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $strings = $zip->getFromName('xl/sharedStrings.xml') ?: '';
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml') ?: '';
        $hasLogo = $zip->locateName('xl/media/logo_wu.png') !== false;
        $styles = $zip->getFromName('xl/styles.xml') ?: '';
        $zip->close();
        // Sheet strings may be inline or shared: look in both.
        $all = html_entity_decode($strings.$sheet, ENT_QUOTES);
        foreach (["Students' Attendance Sheet", 'Lecturer:', 'Subject: Database Systems', 'Week 1', 'Week 15', 'SOK DARA', 'STOPPED', 'Make up Class from'] as $text) {
            $this->assertStringContainsString($text, $all);
        }
        $this->assertStringContainsString('<mergeCell', $sheet);

        // A working template like the sheet: logo, P/L/E/U drop-down and colour rules on the 30 mark
        // columns (G-AJ: 15 weeks x 1 day x 2 periods), filter buttons on the heading row.
        $this->assertTrue($hasLogo);
        $this->assertStringContainsString('<drawing r:id="rIdLogo"/>', $sheet);
        $this->assertStringContainsString('sqref="G12:AJ12"><formula1>"P,L,E,U"</formula1>', html_entity_decode($sheet));
        $this->assertStringContainsString('<conditionalFormatting sqref="G12:AJ12">', $sheet);
        $this->assertStringContainsString('<dxfs count="4">', $styles);
        $this->assertStringContainsString('<autoFilter ref="A10:AP12"/>', $sheet);
        // Totals are formulas with their values filled in. 1P + 1L + 1E + 1U of 4 periods: E counts half
        // like the sheet (shows 0.5), score (1 + 1 + 0.5 - 1) / 4 x 10 = 3.75.
        $this->assertStringContainsString('<c r="AM12" s="', $sheet);
        $this->assertMatchesRegularExpression('/<c r="AM12"[^>]*><f>COUNTIF\(G12:AJ12,&quot;E&quot;\)\*0.5<\/f><v>0.5<\/v>/', $sheet);
        $this->assertMatchesRegularExpression('/<c r="AO12"[^>]*><f>IF\(\(COUNTIF.*?INT\(AL12\/3\).*?<\/f><v>3.75<\/v>/', $sheet);

        // Under the students: marks of each day, the signature box and the office's banner.
        foreach (['Total Present', 'Total Late', 'Total Unexcuse Absent', 'Total Excuse Absent', "Lecturer's Signature", 'Adding names is not allowed.', 'Time: 8:00 - 10:00 AM'] as $text) {
            $this->assertStringContainsString($text, $all);
        }
        $this->assertMatchesRegularExpression('/<c r="G13"[^>]*><f>COUNTIF\(G12:G12,&quot;P&quot;\)<\/f><v>1<\/v>/', $sheet);

        // Export needs its own permission.
        $user = User::factory()->create(['is_active' => true]);
        $this->actingAs($user)->get("/api/attendance/classes/{$class->id}/export")->assertForbidden();
    }

    /** Marks given straight in the database: one session per meeting, `periods_per_meeting` marks each. */
    private function giveMarks(AttendanceClass $class, Student $student, array $marks): void
    {
        $periods = $class->periods_per_meeting;
        foreach (array_chunk($marks, $periods) as $i => $day) {
            $session = AttendanceSession::create([
                'attendance_class_id' => $class->id, 'date' => CarbonImmutable::parse('2026-12-05')->addWeeks($i)->format('Y-m-d'),
                'starts_at' => now(), 'ends_at' => now(), 'code' => substr(md5(uniqid('', true)), 0, 12), 'secret' => str_repeat('a', 64),
            ]);
            foreach ($day as $p => $status) {
                $session->records()->create(['student_id' => $student->id, 'period' => $p + 1, 'status' => $status, 'source' => 'manual']);
            }
        }
    }

    public function test_the_qr_secret_is_never_sent_out(): void
    {
        $this->student();
        [$session] = $this->openSession($this->createClass());

        $json = $this->actingAs($this->admin)->getJson("/api/attendance/sessions/{$session->id}")->assertOk()->getContent();
        $this->assertStringNotContainsString($session->secret, $json);
    }

    public function test_the_office_picks_students_from_the_student_list(): void
    {
        $listed = $this->student();
        $other = Batch::create(['code' => 'B25', 'name_en' => 'Batch 25'])->id;
        $a = $this->student('active', ['batch_id' => $other, 'name_en' => 'AAA PICK']);
        $b = $this->student('active', ['batch_id' => $other, 'name_en' => 'BBB PICK']);
        $dropped = $this->student('dropout', ['batch_id' => $other, 'name_en' => 'CCC PICK']);
        $twin = $this->student('active', ['batch_id' => $other, 'student_code' => $listed->student_code]); // same person, second registration
        $class = $this->createClass();

        $list = "/api/attendance/classes/{$class->id}/candidates";
        $this->getJson("{$list}?search=PICK&active=1")->assertOk()->assertJsonPath('meta.total', 2)->assertJsonPath('data.0.id', $a->id)->assertJsonPath('data.0.listed', false);
        $this->getJson("{$list}?batch_id={$other}")->assertOk()->assertJsonPath('meta.total', 4);
        $this->assertTrue(collect($this->getJson($list)->json('data'))->keyBy('id')[$twin->id]['listed']);

        $add = "/api/attendance/classes/{$class->id}/students";
        $this->postJson($add, ['student_ids' => [$a->id, $b->id, $twin->id]])->assertOk()->assertJsonPath('added', 2)->assertJsonCount(3, 'data.students');
        $this->postJson($add, ['student_ids' => [$twin->id]])->assertStatus(422);
        $this->postJson($add, ['student_ids' => [$dropped->id, 999999]])->assertStatus(422);
        $this->postJson($add, [])->assertStatus(422);

        // They stay when the list is updated, and a removed one can be picked again without a second line.
        $this->assertCount(3, $this->getJson("/api/attendance/classes/{$class->id}")->json('data.students'));
        $this->deleteJson("{$add}/{$a->id}")->assertOk()->assertJsonCount(2, 'data.students');
        $this->postJson($add, ['student_ids' => [$a->id]])->assertOk()->assertJsonCount(3, 'data.students');
        $this->assertSame(3, $class->everyStudent()->count());
    }

    public function test_a_class_with_picked_students_is_not_filled_from_the_main_list(): void
    {
        $picked = $this->student();
        $this->student(); // same batch and shift, not picked
        $class = $this->createClass(['auto_fill' => false]);
        $this->assertSame(0, $class->students()->count());

        $this->postJson("/api/attendance/classes/{$class->id}/students", ['student_ids' => [$picked->id]])->assertOk();
        $this->postJson("/api/attendance/classes/{$class->id}/fill")->assertOk()->assertJsonPath('data.auto_fill', false)->assertJsonCount(1, 'data.students');
        $this->getJson("/api/attendance/classes/{$class->id}")->assertJsonCount(1, 'data.students');

        // Switched back to automatic: the other student comes too.
        $this->putJson("/api/attendance/classes/{$class->id}", $this->classPayload(['auto_fill' => true]))->assertOk()->assertJsonCount(2, 'data.students');
    }

    public function test_the_office_is_warned_about_a_busy_lecturer_or_room_and_may_save_anyway(): void
    {
        $dara = Lecturer::create(['code' => 'L001', 'name_en' => 'SOK DARA', 'is_active' => true]);
        $first = $this->createClass(['lecturer_id' => $dara->id]);
        $url = '/api/attendance/classes';

        // Same lecturer, one common day, overlapping hours.
        $this->postJson($url, $this->classPayload(['lecturer_id' => $dara->id, 'room' => 'B1', 'weekdays' => [1], 'start_time' => '09:00', 'end_time' => '11:00']))
            ->assertStatus(409)->assertJsonPath('clashes.0.type', 'lecturer')->assertJsonCount(1, 'clashes');
        // Same room, written another way.
        $this->postJson($url, $this->classPayload(['room' => ' a201 ']))->assertStatus(409)->assertJsonPath('clashes.0.type', 'room');
        $this->assertSame(1, AttendanceClass::count());

        // Straight after, another day or another term is fine.
        $this->createClass(['allow_clash' => false, 'lecturer_id' => $dara->id, 'start_time' => '10:00', 'end_time' => '12:00']);
        $this->createClass(['allow_clash' => false, 'lecturer_id' => $dara->id, 'weekdays' => [2]]);
        $this->createClass(['allow_clash' => false, 'lecturer_id' => $dara->id, 'starts_on' => '2027-04-01', 'ends_on' => '2027-07-31']);

        $free = $this->createClass(['allow_clash' => false, 'room' => 'C1']);
        $this->putJson("{$url}/{$free->id}/lecturer", ['lecturer_id' => $dara->id])->assertStatus(409);
        $this->assertNull($free->refresh()->lecturer_id);
        $this->putJson("{$url}/{$free->id}/lecturer", ['lecturer_id' => $dara->id, 'allow_clash' => true])->assertOk()->assertJsonPath('data.lecturer.id', $dara->id);

        $rows = collect($this->getJson('/api/attendance/timetable')->assertOk()->assertJsonCount(5, 'data')->json('data'))->keyBy('id');
        $this->assertSame([$free->id], array_column($rows[$first->id]['clashes'], 'class_id'));
        $this->putJson("{$url}/{$free->id}/lecturer", ['lecturer_id' => null])->assertOk()->assertJsonPath('data.lecturer', null);
        // Saving a class again is not a clash with itself.
        $this->putJson("{$url}/{$first->id}", $this->classPayload(['lecturer_id' => $dara->id]))->assertOk();
    }

    public function test_class_set_up_is_for_the_office_and_its_campuses_only(): void
    {
        $student = $this->student();
        $class = $this->createClass();
        $away = Campus::create(['code' => 'TWO', 'name_en' => 'Two']);
        $far = $this->student('active', ['campus_id' => $away->id]);

        // A lecturer of the class can open it, but not pick students or teachers.
        $lecturer = User::factory()->create(['is_active' => true]);
        $lecturer->roles()->sync([LecturerAccounts::role()->id]);
        $class->update(['lecturer_id' => Lecturer::create(['code' => 'L9', 'name_en' => 'NINE', 'is_active' => true, 'user_id' => $lecturer->id])->id]);
        $this->actingAs($lecturer)->getJson("/api/attendance/classes/{$class->id}")->assertOk();
        $this->getJson('/api/attendance/timetable')->assertForbidden();
        $this->getJson("/api/attendance/classes/{$class->id}/candidates")->assertForbidden();
        $this->putJson("/api/attendance/classes/{$class->id}/lecturer", ['lecturer_id' => null])->assertForbidden();
        $this->postJson("/api/attendance/classes/{$class->id}/students", ['student_ids' => [$student->id]])->assertForbidden();

        // Office staff of the other campus: neither this class nor students outside their campus.
        $office = User::factory()->create(['is_active' => true]);
        $office->roles()->sync($this->admin->roles->pluck('id'));
        $office->campuses()->sync([$away->id]);
        $this->actingAs($office)->getJson('/api/attendance/timetable')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/attendance/classes/{$class->id}/candidates")->assertNotFound();
        $this->putJson("/api/attendance/classes/{$class->id}/lecturer", ['lecturer_id' => null])->assertNotFound();
        $office->campuses()->sync([$this->campus->id]);
        $this->actingAs(User::findOrFail($office->id))->postJson("/api/attendance/classes/{$class->id}/students", ['student_ids' => [$far->id]])->assertStatus(422);
    }

    public function test_students_are_imported_into_a_class_from_a_file(): void
    {
        $class = $this->createClass(['auto_fill' => false]);
        $a = $this->student('active', ['student_code' => '0030001']);
        $old = Batch::create(['code' => 'B20', 'name_en' => 'Batch 20'])->id;
        $b = $this->student('active', ['student_code' => '0030002']);
        $this->student('active', ['student_code' => '0030002', 'batch_id' => $old]); // newer registration, another batch
        $dropped = $this->student('dropout', ['student_code' => '0030003']);
        $this->student('active', ['student_code' => '30004']);
        $this->postJson("/api/attendance/classes/{$class->id}/students", ['student_ids' => [$a->id]])->assertOk();

        $url = "/api/attendance/classes/{$class->id}/students/import";
        $file = fn (string $text = "Class list,\nNo,Student ID\n1,30001\n2,30002\n3,30003\n4,30004\n5,30002\n6,99999\n") => UploadedFile::fake()->createWithContent('list.csv', $text);
        $this->post($url, ['file' => $file(), 'dry_run' => 1], ['Accept' => 'application/json'])->assertOk()
            ->assertJsonPath('added', 2)->assertJsonPath('already', 1)->assertJsonPath('total', 6)->assertJsonPath('students.0.id', $b->id);
        $this->assertSame(1, $class->students()->count()); // the check saves nothing

        $report = $this->post($url, ['file' => $file()], ['Accept' => 'application/json'])->assertOk()->json();
        $this->assertEqualsCanonicalizing([$a->id, $b->id, $dropped->id], $class->students()->pluck('students.id')->all());
        $messages = implode(' ', array_column($report['problems'], 'message'));
        foreach (['Did you mean 30004?', '0030002 is already in row 4', '0099999 was not found', 'not Active'] as $text) {
            $this->assertStringContainsString($text, $messages);
        }
        $this->post($url, ['file' => $file("Name\nSOK\n")], ['Accept' => 'application/json'])->assertStatus(422)->assertJsonPath('added', 0);

        $this->actingAs(User::factory()->create(['is_active' => true]))->post($url, ['file' => $file()], ['Accept' => 'application/json'])->assertForbidden();
    }

    public function test_a_class_meets_one_day_a_week_and_its_list_stops_at_thirty_sessions(): void
    {
        $url = '/api/attendance/classes';
        $this->actingAs($this->admin)->postJson($url, $this->classPayload(['weekdays' => [1, 3]]))->assertStatus(422)->assertJsonValidationErrors('weekdays');
        // Only an Administrator may add a third session; the rest of the office cannot.
        $role = Role::create(['name' => 'Office']);
        $role->permissions()->sync(Permission::whereIn('key', ['attendance.view', 'attendance.create'])->pluck('id'));
        $office = User::factory()->create(['is_active' => true]);
        $office->roles()->attach($role->id);
        $this->actingAs($office)->postJson($url, $this->classPayload(['periods_per_meeting' => 3]))->assertStatus(422)->assertJsonValidationErrors('periods_per_meeting');
        $this->actingAs($this->admin)->postJson($url, $this->classPayload(['periods_per_meeting' => 3, 'subject' => 'Extra', 'weekdays' => [3], 'room' => 'C3']))->assertSuccessful();

        // One lecturer, several classes: each with its own list.
        $dara = Lecturer::create(['code' => 'L900', 'name_en' => 'DARA', 'is_active' => true]);
        $class = $this->createClass(['lecturer_id' => $dara->id, 'periods_per_meeting' => 2]);
        $this->createClass(['lecturer_id' => $dara->id, 'periods_per_meeting' => 2, 'subject' => 'Networks', 'weekdays' => [2], 'room' => 'B2']);

        // 14 days held, then the 15th; a 16th is refused, whether it is a normal or a make-up day.
        foreach (range(1, 14) as $i) {
            AttendanceSession::create([
                'attendance_class_id' => $class->id, 'date' => CarbonImmutable::parse('2026-09-01')->addDays($i)->format('Y-m-d'),
                'starts_at' => now(), 'ends_at' => now(), 'code' => "past{$i}", 'secret' => str_repeat('a', 64),
            ]);
        }
        $this->openSession($class);
        $this->assertSame(15, $class->sessions()->count());
        $this->travel(1)->days();
        CarbonImmutable::setTestNow(CarbonImmutable::getTestNow()->addDay());
        $this->actingAs($this->admin)->postJson("{$url}/{$class->id}/sessions", ['kind' => 'makeup', 'kind_note' => 'Holiday'])
            ->assertStatus(422)->assertJsonValidationErrors('date');
        $this->assertSame(15, $class->sessions()->count());
    }

    public function test_only_the_office_sees_the_parents_telegram(): void
    {
        $student = $this->student('active', ['parent_telegram' => '012 345 678']);
        $lecturer = Lecturer::create(['code' => 'L901', 'name_en' => 'DARA', 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);
        $class = $this->createClass(['lecturer_id' => $lecturer->id]);
        $url = "/api/attendance/classes/{$class->id}";

        $this->actingAs($this->admin)->getJson($url)->assertOk()->assertJsonPath('data.students.0.parent_telegram', '012 345 678');
        $this->actingAs(User::findOrFail($lecturer->refresh()->user_id))->getJson($url)->assertOk()->assertJsonMissingPath('data.students.0.parent_telegram');

        foreach (['012 345 678' => true, '+85512345678' => true, '@sok_dara' => true, 'https://t.me/x?y' => false, 'ab' => false] as $value => $valid) {
            $errors = validator(['parent_telegram' => $value], ['parent_telegram' => (new StudentRequest)->rules()['parent_telegram']])->errors();
            $this->assertSame($valid, $errors->isEmpty(), $value);
        }
        $this->assertSame($student->id, $class->students()->first()->id);
    }

    public function test_a_deleted_class_is_hidden_everywhere_but_keeps_its_attendance(): void
    {
        $student = $this->student();
        $class = $this->createClass();
        [$session, $token] = $this->openSession($class);
        $scan = ['student_code' => $student->student_code, 'session' => $session->code, 'token' => $token];
        $phone = $this->flushHeaders()->postJson('/api/public/attendance/sign-in', $scan)->assertOk()->json('data.token');
        $this->scan($phone, $session, $token)->assertOk();
        $this->flushHeaders();

        $this->actingAs($this->admin)->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();

        $this->assertSoftDeleted('attendance_classes', ['id' => $class->id, 'deleted_by' => $this->admin->id]);
        $this->assertSame(1, AttendanceRecord::query()->where('attendance_session_id', $session->id)->count());
        $this->assertDatabaseHas('attendance_class_students', ['attendance_class_id' => $class->id, 'student_id' => $student->id]);

        $this->getJson('/api/attendance/classes')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/attendance/timetable')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson('/api/attendance/summary')->assertOk()->assertJsonPath('data.classes', 0)->assertJsonPath('data.open_today', 0);
        $this->getJson("/api/attendance/classes/{$class->id}")->assertNotFound();
        $this->getJson("/api/attendance/sessions/{$session->id}")->assertNotFound();
        $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertNotFound();
        // The QR code still on the lecturer's screen no longer works.
        $this->scan($phone, $session, $token)->assertJsonPath('reason', 'closed');
        $this->flushHeaders();

        // The same class can be made again, without a clash with the deleted one.
        $this->actingAs($this->admin)->postJson('/api/attendance/classes', $this->classPayload())->assertCreated();
        // The report card shows the new class only.
        $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()->assertJsonCount(1, 'data.0.subjects');
    }

    public function test_the_office_restores_a_deleted_class_with_its_attendance(): void
    {
        $student = $this->student();
        $class = $this->createClass();
        $this->giveMarks($class, $student, ['present']);
        $this->actingAs($this->admin)->getJson('/api/attendance/classes/deleted')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson("/api/attendance/classes/{$class->id}/restore")->assertNotFound(); // not deleted
        $this->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();

        $this->getJson('/api/attendance/classes/deleted')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.id', $class->id)->assertJsonPath('data.0.deleted_by', $this->admin->name)
            ->assertJsonPath('data.0.students_count', 1)->assertJsonPath('data.0.sessions_count', 1);
        $this->getJson('/api/attendance/classes/deleted?search=nothing')->assertOk()->assertJsonCount(0, 'data');

        $this->putJson("/api/attendance/classes/{$class->id}/restore")->assertOk();

        $this->assertNotSoftDeleted($class);
        $this->assertNull($class->refresh()->deleted_by);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'AttendanceClass', 'record_id' => $class->id, 'event' => 'restored', 'causer_id' => $this->admin->id]);
        $this->getJson('/api/attendance/classes/deleted')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/attendance/classes/{$class->id}")->assertOk()->assertJsonPath('data.students.0.totals.present', 1);
        $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()->assertJsonCount(1, 'data.0.subjects');
    }

    public function test_restoring_a_class_that_was_made_again_warns_first(): void
    {
        $class = $this->createClass();
        $this->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();
        // Another day and room: no clash of time, but the same students would have the subject twice.
        $again = $this->createClass(['weekdays' => [3], 'room' => 'B1']);

        $this->putJson("/api/attendance/classes/{$class->id}/restore")->assertStatus(409)
            ->assertJsonCount(1, 'clashes')->assertJsonPath('clashes.0.type', 'same')->assertJsonPath('clashes.0.class_id', $again->id);
        $this->assertSoftDeleted($class);
        $this->putJson("/api/attendance/classes/{$class->id}/restore", ['allow_clash' => true])->assertOk();
        $this->assertNotSoftDeleted($class);
    }

    public function test_only_the_office_of_the_campus_sees_and_restores_deleted_classes(): void
    {
        $lecturer = Lecturer::create(['code' => 'L903', 'name_en' => 'DARA', 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);
        $teacher = User::findOrFail($lecturer->refresh()->user_id);
        $teacher->roles()->first()->permissions()->attach(Permission::where('key', 'attendance.delete')->value('id'));
        $class = $this->createClass(['lecturer_id' => $lecturer->id]);
        $this->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();

        $this->actingAs($teacher->refresh())->getJson('/api/attendance/classes/deleted')->assertForbidden();
        $this->putJson("/api/attendance/classes/{$class->id}/restore")->assertForbidden();

        $role = Role::create(['name' => 'Other campus office', 'slug' => 'other-campus-office']);
        $role->permissions()->sync(Permission::whereIn('key', ['attendance.view', 'attendance.create', 'attendance.delete'])->pluck('id'));
        $office = User::factory()->create();
        $office->roles()->sync([$role->id]);
        $office->campuses()->sync([Campus::create(['code' => 'AWAY', 'name_en' => 'Away'])->id]);
        $this->actingAs($office->refresh())->getJson('/api/attendance/classes/deleted')->assertOk()->assertJsonCount(0, 'data');
        $this->putJson("/api/attendance/classes/{$class->id}/restore")->assertNotFound();
        $this->assertSoftDeleted($class);
    }

    public function test_a_lecturer_cannot_delete_a_class_even_with_the_delete_permission(): void
    {
        $lecturer = Lecturer::create(['code' => 'L902', 'name_en' => 'DARA', 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);
        $user = User::findOrFail($lecturer->refresh()->user_id);
        $user->roles()->first()->permissions()->attach(Permission::where('key', 'attendance.delete')->value('id'));
        $class = $this->createClass(['lecturer_id' => $lecturer->id]);

        $this->actingAs($user->refresh())->deleteJson("/api/attendance/classes/{$class->id}")->assertForbidden();
        $this->assertNotSoftDeleted($class);
    }

    public function test_every_change_of_a_class_is_in_the_audit_log(): void
    {
        $lecturer = Lecturer::create(['code' => 'L904', 'name_en' => 'DARA', 'is_active' => true]);
        $class = $this->createClass(['room' => 'A1']);
        $url = "/api/attendance/classes/{$class->id}";
        $this->putJson($url, $this->classPayload(['room' => 'A1', 'allow_clash' => true]))->assertOk(); // nothing changed: no line
        $this->putJson("{$url}/lecturer", ['lecturer_id' => $lecturer->id])->assertOk();
        $this->putJson("{$url}/disabled", ['disabled' => true])->assertOk();
        $this->deleteJson($url)->assertNoContent();
        $this->putJson("{$url}/restore")->assertOk();

        $lines = collect($this->getJson('/api/admin/audit-logs?area=attendance')->assertOk()->json('data'))->reverse()->values();
        $this->assertSame(['created', 'updated', 'updated', 'deleted', 'restored'], $lines->pluck('event')->all());
        $this->assertSame([['lecturer' => null], ['lecturer' => 'DARA']], [$lines[1]['old'], $lines[1]['new']]);
        $this->assertSame([['disabled' => false], ['disabled' => true]], [$lines[2]['old'], $lines[2]['new']]);
        $this->assertSame([$class->subject, 'DARA', 'A1'], [$lines[3]['old']['subject'], $lines[3]['old']['lecturer'], $lines[3]['old']['room']]);
        $this->assertSame([$this->admin->name, $class->subject], [$lines[3]['causer']['name'], $lines[3]['subject']['label']]);
    }

    public function test_the_audit_log_hides_classes_of_other_campuses(): void
    {
        $class = $this->createClass();
        $this->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();
        $role = Role::create(['name' => 'Auditor', 'slug' => 'auditor']);
        $role->permissions()->sync(Permission::where('key', 'audit-log.view')->pluck('id'));

        foreach ([[$class->campus_id, 2], [Campus::create(['code' => 'AWAY', 'name_en' => 'Away'])->id, 0]] as [$campus, $lines]) {
            $auditor = User::factory()->create();
            $auditor->roles()->sync([$role->id]);
            $auditor->campuses()->sync([$campus]);
            $this->actingAs($auditor->refresh())->getJson('/api/admin/audit-logs?area=attendance')->assertOk()->assertJsonCount($lines, 'data');
        }
    }

    public function test_classes_deleted_before_they_were_logged_get_their_line_once(): void
    {
        $class = $this->createClass();
        $this->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();
        $logs = fn () => DB::table('activity_logs')->where('record_type', 'AttendanceClass')->where('event', 'deleted');
        $logs()->delete();

        $migration = require database_path('migrations/2027_01_23_090000_log_deleted_attendance_classes.php');
        $migration->up();
        $migration->up();

        $this->assertSame(1, $logs()->count());
        $this->assertSame($this->admin->id, (int) $logs()->value('causer_id'));
        $this->assertSame((string) DB::table('attendance_classes')->where('id', $class->id)->value('deleted_at'), (string) $logs()->value('created_at'));
    }
}
