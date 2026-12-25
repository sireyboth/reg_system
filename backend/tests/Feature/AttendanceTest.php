<?php

namespace Tests\Feature;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceSession;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Role;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\AbsenceRules;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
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
            'weekdays' => [1, 3], 'start_time' => '08:00', 'end_time' => '10:00',
            'periods_per_meeting' => 1, 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31', ...$overrides,
        ];
    }

    private function createClass(array $overrides = []): AttendanceClass
    {
        $id = $this->actingAs($this->admin)->postJson('/api/attendance/classes', $this->classPayload($overrides))->assertCreated()->json('data.id');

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
        return $this->withHeaders($phone ? ['Authorization' => "Bearer {$phone}"] : [])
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
        $sessionId = $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$moved->id}/sessions")->assertOk()->json('data.id');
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

        // The QR code comes back at 09:35, 10 minutes after the first 90 were over: Late counts from 09:35.
        $this->at('2026-12-21 02:35:00');
        $token = $this->openSession($class)[1];
        $this->at('2026-12-21 02:50:00'); // exactly 15 minutes: still present
        $token = $this->openSession($class)[1];
        $this->scan($phone, $session, $token)->assertOk()->assertJsonPath('data.status', 'present')->assertJsonPath('data.period', 2)->assertJsonPath('data.already', false);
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

        $id = $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/sessions/by-hand", ['date' => '2026-12-16'])->assertOk()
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
}
