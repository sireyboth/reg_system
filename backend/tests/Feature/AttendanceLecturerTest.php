<?php

namespace Tests\Feature;

use App\Models\AcademicYear;
use App\Models\Attendance\AcademicEvent;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceDevice;
use App\Models\Attendance\AttendanceSession;
use App\Models\Attendance\AttendanceTerm;
use App\Models\Attendance\TelegramContact;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\EGrade;
use App\Services\Attendance\LecturerAccounts;
use App\Services\Attendance\ParentBot;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

/** Lecturer accounts, the lecturer list import, the E-Grade and the report card. */
class AttendanceLecturerTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $campus;

    private Batch $batch;

    private Shift $shift;

    protected function setUp(): void
    {
        parent::setUp();
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2026-12-21 00:55:00', 'UTC')); // Monday 07:55 local
        Carbon::setTestNow(CarbonImmutable::getTestNow());
        $this->withHeader('Origin', 'http://localhost:3000'); // the SPA: session requests
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->campus = Campus::firstOrCreate(['code' => 'MAIN'], ['name_en' => 'Main']);
        $this->batch = Batch::firstOrCreate(['code' => 'B24'], ['name_en' => 'Batch 24']);
        $this->shift = Shift::firstOrCreate(['code' => 'EVE'], ['name_en' => 'Evening']);
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function lecturer(string $code = 'L001', string $name = 'SOK DARA'): Lecturer
    {
        $lecturer = Lecturer::create(['code' => $code, 'name_en' => $name, 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);

        return $lecturer->refresh();
    }

    /** The lecturer's user after choosing their own password. */
    private function readyUser(Lecturer $lecturer): User
    {
        $user = User::findOrFail($lecturer->user_id);
        $user->forceFill(['must_change_password' => false])->save();

        return $user;
    }

    private function student(array $attributes = []): Student
    {
        $student = Student::factory()->create(['campus_id' => $this->campus->id, 'batch_id' => $this->batch->id, 'shift_id' => $this->shift->id, ...$attributes]);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => 'active']);

        return $student->refresh();
    }

    private function createClass(?Lecturer $lecturer = null, array $overrides = []): AttendanceClass
    {
        $id = $this->actingAs($this->admin)->postJson('/api/attendance/classes', [
            'campus_id' => $this->campus->id, 'batch_id' => $this->batch->id, 'shift_id' => $this->shift->id, 'lecturer_id' => $lecturer?->id,
            'year_level' => 1, 'semester' => 1, 'subject' => 'Reading Skill 1', 'room' => '203', 'weekdays' => [1],
            'start_time' => '17:30', 'end_time' => '20:30', 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31', 'allow_clash' => true, ...$overrides,
        ])->assertCreated()->json('data.id');

        return AttendanceClass::findOrFail($id);
    }

    /** Semester 1 of the academic calendar, for every year level. */
    private function term(): AttendanceTerm
    {
        $year = AcademicYear::firstOrCreate(['code' => 'T2026'], ['name_en' => '2026-2027', 'start_year' => 2026, 'end_year' => 2027]);
        $this->actingAs($this->admin)->postJson('/api/attendance/terms', ['academic_year_id' => $year->id, 'semester' => 1, 'year_level' => 0, 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31'])->assertCreated();

        return AttendanceTerm::query()->latest('id')->firstOrFail();
    }

    private function giveMarks(AttendanceClass $class, Student $student, array $marks): void
    {
        foreach (array_chunk($marks, 2) as $i => $day) {
            $session = AttendanceSession::create([
                'attendance_class_id' => $class->id, 'date' => CarbonImmutable::parse('2026-12-07')->addWeeks($i)->format('Y-m-d'),
                'starts_at' => now(), 'ends_at' => now(), 'code' => substr(md5(uniqid('', true)), 0, 12), 'secret' => str_repeat('a', 64),
            ]);
            foreach ($day as $p => $status) {
                $session->records()->create(['student_id' => $student->id, 'period' => $p + 1, 'status' => $status, 'source' => 'manual']);
            }
        }
    }

    private function signIn(string $code, string $password)
    {
        return $this->postJson('/lecturer/login', ['code' => $code, 'password' => $password]);
    }

    public function test_a_lecturer_may_keep_the_first_password_or_choose_another(): void
    {
        $this->lecturer();
        $this->signIn('l001', '123')->assertOk();
        $this->assertAuthenticated('web');

        $this->getJson('/api/user')->assertOk()->assertJsonPath('is_lecturer', true);
        $this->getJson('/api/attendance/classes')->assertOk(); // works on 123, nothing to change first

        $change = fn (string $current, string $new) => $this->putJson('/api/user/password', ['current_password' => $current, 'password' => $new, 'password_confirmation' => $new]);
        $change('wrong', 'my-own-pass')->assertStatus(422)->assertJsonValidationErrors('current_password');
        $change('123', 'short')->assertStatus(422)->assertJsonValidationErrors('password');
        $change('123', '123456')->assertOk();
        $this->getJson('/api/attendance/classes')->assertOk();
        $this->assertFalse(User::findOrFail(Lecturer::where('code', 'L001')->value('user_id'))->must_change_password);
        // Office accounts keep the longer rule.
        $this->actingAs($this->admin)->putJson('/api/user/password', ['current_password' => 'password', 'password' => '123456', 'password_confirmation' => '123456'])->assertJsonValidationErrors('password');
    }

    public function test_only_the_office_sets_up_or_changes_a_class_and_a_lecturers_name(): void
    {
        $lecturer = $this->lecturer();
        $class = $this->createClass($lecturer);
        $this->actingAs($this->readyUser($lecturer));

        $this->postJson('/api/attendance/classes', [])->assertForbidden();
        $this->putJson("/api/attendance/classes/{$class->id}", ['subject' => 'Renamed'])->assertForbidden();
        $this->postJson('/api/attendance/my-classes', [])->assertNotFound();
        $this->putJson("/api/attendance/classes/{$class->id}/schedule", [])->assertNotFound();
        $this->putJson('/api/attendance/my-info', ['name_en' => 'Someone Else'])->assertNotFound();
        $this->putJson("/api/attendance/lecturers/{$lecturer->id}", ['name_en' => 'Someone Else'])->assertForbidden();
        $this->postJson("/api/attendance/classes/{$class->id}/unlocks", ['date' => '2026-12-14', 'reason' => 'x'])->assertForbidden();
        $this->assertSame(['Reading Skill 1', 'SOK DARA'], [$class->refresh()->subject, $lecturer->refresh()->name_en]);
    }

    public function test_a_day_without_a_qr_code_is_marked_only_after_the_office_unlocks_it(): void
    {
        $lecturer = $this->lecturer();
        $student = $this->student();
        $class = $this->createClass($lecturer); // Mondays
        $byHand = fn () => $this->postJson("/api/attendance/classes/{$class->id}/sessions/by-hand", ['date' => '2026-12-14']);

        $this->actingAs($this->readyUser($lecturer));
        $byHand()->assertForbidden();
        $this->assertSame(0, $class->sessions()->count());

        $this->actingAs($this->admin)->postJson("/api/attendance/classes/{$class->id}/unlocks", ['date' => '2026-12-14'])->assertJsonValidationErrors('reason');
        $this->postJson("/api/attendance/classes/{$class->id}/unlocks", ['date' => '2026-12-14', 'reason' => 'Phone had no battery'])->assertOk()
            ->assertJsonPath('data.unlocks.0.date', '2026-12-14');

        $this->actingAs($this->readyUser($lecturer));
        $id = $byHand()->assertOk()->assertJsonPath('data.locked', false)->assertJsonPath('data.manual_reason', 'Phone had no battery')->json('data.id');
        $mark = fn () => $this->putJson("/api/attendance/sessions/{$id}/students/{$student->id}", ['status' => 'present']);
        $mark()->assertOk();

        // Locked again: the marks stay, but the lecturer can no longer change or close that day.
        $this->actingAs($this->admin)->deleteJson("/api/attendance/classes/{$class->id}/unlocks?date=2026-12-14")->assertOk();
        $this->actingAs($this->readyUser($lecturer));
        $mark()->assertForbidden();
        $this->putJson("/api/attendance/sessions/{$id}/rest", ['status' => 'present'])->assertForbidden();
        $this->postJson("/api/attendance/sessions/{$id}/close")->assertForbidden();
        $this->actingAs($this->admin);
        $mark()->assertOk();
    }

    public function test_classes_follow_the_academic_calendar_of_the_office(): void
    {
        $lecturer = $this->lecturer();
        $student = $this->student();
        $url = '/api/attendance/terms';
        $this->actingAs($this->readyUser($lecturer))->getJson($url)->assertForbidden();
        $this->postJson($url, [])->assertForbidden();

        $term = $this->term();
        $this->actingAs($this->admin)->postJson($url, $term->only(['academic_year_id', 'semester', 'year_level']) + ['starts_on' => '2026-12-01', 'ends_on' => '2027-03-31'])->assertJsonValidationErrors('semester');
        $this->putJson("{$url}/{$term->id}", ['starts_on' => '2026-12-01', 'ends_on' => '2026-11-01'])->assertJsonValidationErrors('ends_on');

        $mine = $this->createClass(null, ['subject' => 'Writing Skill', 'academic_year_id' => $term->academic_year_id, 'weekdays' => [2], 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31'])->id;
        $typed = $this->createClass(null, ['subject' => 'Own dates', 'ends_on' => '2027-02-15']);

        // A correction reaches the class that uses the calendar, and its students still count from the first day.
        $this->actingAs($this->admin)->putJson("{$url}/{$term->id}", ['starts_on' => '2026-12-07', 'ends_on' => '2027-04-05', 'makeup_starts_on' => '2027-04-06', 'makeup_ends_on' => '2027-04-12'])
            ->assertOk()->assertJsonPath('data.0.classes_count', 1);
        $class = AttendanceClass::findOrFail($mine);
        $this->assertSame(['2026-12-07', '2027-04-05', '2027-04-12'], [$class->starts_on->format('Y-m-d'), $class->ends_on->format('Y-m-d'), $class->makeup_ends_on->format('Y-m-d')]);
        $this->assertSame('2026-12-07', substr((string) $class->students()->findOrFail($student->id)->pivot->joined_on, 0, 10));
        $this->assertSame('2027-02-15', $typed->refresh()->ends_on->format('Y-m-d'));

        // Year 1 gets dates of its own; another year still has the dates of every year.
        $this->postJson($url, ['academic_year_id' => $term->academic_year_id, 'semester' => 1, 'year_level' => 1, 'starts_on' => '2026-12-14', 'ends_on' => '2027-04-20'])->assertCreated();
        $this->assertSame('2026-12-14', $class->refresh()->starts_on->format('Y-m-d'));
        $this->assertNull($class->makeup_ends_on);
        $this->actingAs($this->admin)->deleteJson("{$url}/{$class->attendance_term_id}")->assertOk()->assertJsonCount(1, 'data');
        $this->assertSame('2027-04-20', $class->refresh()->ends_on->format('Y-m-d')); // keeps its dates
    }

    public function test_a_class_without_scores_comes_with_a_sample_e_grade(): void
    {
        $lecturer = $this->lecturer();
        $class = $this->createClass($lecturer);
        $sheet = $this->actingAs($this->readyUser($lecturer))->getJson("/api/attendance/classes/{$class->id}/grades")->assertOk()
            ->assertJsonCount(0, 'data.students')->assertJsonCount(5, 'data.sample')->json('data');
        $this->assertEquals($sheet['max']['attendance'], $sheet['sample'][0]['attendance']); // 30 P = full marks
        $this->assertTrue($sheet['sample'][0]['passed']);
        $this->assertFalse($sheet['sample'][4]['passed']);
        $this->assertDatabaseCount('attendance_grades', 0);
    }

    public function test_a_class_on_another_date_is_a_make_up_or_substitute_everywhere(): void
    {
        $lecturer = $this->lecturer();
        $student = $this->student();
        $class = $this->createClass($lecturer); // Mondays
        foreach (['2026-12-14', '2026-12-17', '2026-12-18'] as $date) {
            $this->postJson("/api/attendance/classes/{$class->id}/unlocks", ['date' => $date, 'reason' => 'Forgot'])->assertOk();
        }
        $this->actingAs($this->readyUser($lecturer));
        $add = fn (array $day) => $this->postJson("/api/attendance/classes/{$class->id}/sessions/by-hand", $day);

        $normal = $add(['date' => '2026-12-14'])->assertOk()->assertJsonPath('data.kind', null)->json('data.id');
        $add(['date' => '2026-12-17'])->assertJsonValidationErrors('kind'); // a Thursday
        $add(['date' => '2026-12-17', 'kind' => 'party'])->assertJsonValidationErrors('kind');
        $id = $add(['date' => '2026-12-17', 'kind' => 'makeup', 'kind_note' => 'Public holiday'])->assertOk()->assertJsonPath('data.kind', 'makeup')->json('data.id');
        $this->putJson("/api/attendance/sessions/{$id}/rest", ['status' => 'present'])->assertOk();

        // Fixing the date keeps the marks.
        $move = fn (array $day) => $this->putJson("/api/attendance/sessions/{$id}/day", $day);
        $move(['date' => '2026-12-14'])->assertJsonValidationErrors('date');
        $move(['date' => '2026-12-18'])->assertJsonValidationErrors('kind');
        $move(['date' => '2026-12-30', 'kind' => 'makeup'])->assertJsonValidationErrors('date');
        $move(['date' => '2026-12-18', 'kind' => 'substitute', 'kind_note' => 'Taught by Mr. Lim'])->assertOk()
            ->assertJsonPath('data.date', '2026-12-18')->assertJsonPath('data.students.0.marks', ['present', 'present']);
        $this->assertSame('2026-12-18 10:30:00', AttendanceSession::findOrFail($id)->starts_at->format('Y-m-d H:i:s')); // 17:30 local
        $this->getJson("/api/attendance/classes/{$class->id}")->assertJsonPath('data.sessions.0.kind', null)->assertJsonPath('data.sessions.1.kind', 'substitute')
            ->assertJsonPath('data.students.0.score', 10);

        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($this->get("/api/attendance/classes/{$class->id}/export")->assertOk()->baseResponse->getFile()->getPathname()));
        foreach ([1, 2] as $n) {
            $this->assertStringContainsString('Substitute: 18-Dec-26 (Taught by Mr. Lim)', (string) $zip->getFromName("xl/worksheets/sheet{$n}.xml"));
        }
        $this->assertStringContainsString('d-mmm-yy" Substitute"', html_entity_decode((string) $zip->getFromName('xl/styles.xml'), ENT_QUOTES));
        $zip->close();

        $this->actingAs($this->readyUser($this->lecturer('L002', 'OTHER')))->putJson("/api/attendance/sessions/{$normal}/day", ['date' => '2026-12-14'])->assertNotFound();
        $this->actingAs($this->admin)->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()
            ->assertJsonPath('data.0.subjects.0.changed_days', [['date' => '2026-12-18', 'kind' => 'substitute']]);
    }

    /** The registrar's rule: P = 1, U = -1, E = 0.5, every 3 L = -1; 30 P of a semester = the full attendance marks. */
    public function test_thirty_points_become_the_marks_attendance_gives(): void
    {
        $grades = app(EGrade::class);
        $marks = fn (int $p, int $l, int $e, int $u, int $max) => $grades->result(['present' => $p, 'late' => $l, 'excused' => $e, 'unexcused' => $u], null, ['attendance' => $max])['attendance'];
        $this->assertSame([10.0, 15.0], [$marks(30, 0, 0, 0, 10), $marks(30, 0, 0, 0, 15)]);
        $this->assertSame(9.33, $marks(29, 0, 0, 1, 10));  // 28 of 30
        $this->assertSame(9.83, $marks(29, 0, 1, 0, 10));  // 29.5 of 30
        $this->assertSame(9.67, $marks(27, 3, 0, 0, 10));  // 29 of 30
    }

    public function test_five_wrong_passwords_lock_the_account_until_the_office_resets_it(): void
    {
        $lecturer = $this->lecturer();
        for ($i = 0; $i < 5; $i++) {
            $this->signIn('L001', 'wrong')->assertStatus(422);
        }
        $this->signIn('L001', '123')->assertStatus(422); // the right one no longer works
        $this->assertGuest('web');

        $this->actingAs($this->admin)->getJson('/api/attendance/lecturers?locked=1')->assertOk()
            ->assertJsonPath('data.0.account', 'locked')->assertJsonPath('locked', 1);
        $this->postJson("/api/attendance/lecturers/{$lecturer->id}/reset-password", ['password' => 'newpass1'])->assertOk();
        $this->getJson('/api/attendance/lecturers')->assertJsonPath('data.0.account', 'first_password');
        auth('web')->logout();
        $this->signIn('L001', 'newpass1')->assertOk();
    }

    public function test_a_wrong_password_count_starts_again_after_a_good_sign_in(): void
    {
        $lecturer = $this->lecturer();
        for ($i = 0; $i < 4; $i++) {
            $this->signIn('L001', 'wrong')->assertStatus(422);
        }
        $this->signIn('L001', '123')->assertOk();
        $this->assertSame(0, User::find($lecturer->user_id)->failed_sign_ins);
    }

    public function test_lecturer_accounts_cannot_use_the_staff_form_and_staff_accounts_cannot_be_reset_here(): void
    {
        $lecturer = $this->lecturer();
        $this->postJson('/login', ['email' => User::find($lecturer->user_id)->email, 'password' => '123'])->assertStatus(422);

        $staff = User::factory()->create(['is_active' => true]);
        $other = Lecturer::create(['code' => 'L002', 'name_en' => 'STAFF', 'is_active' => true, 'user_id' => $staff->id]);
        $this->signIn('L002', 'password')->assertStatus(422);
        $this->actingAs($this->admin)->postJson("/api/attendance/lecturers/{$other->id}/reset-password")->assertStatus(422);
    }

    public function test_a_lecturer_reaches_only_their_own_class_and_no_office_page(): void
    {
        $mine = $this->lecturer();
        $student = $this->student();
        $class = $this->createClass($mine);
        $others = $this->createClass($this->lecturer('L002', 'OTHER'), ['subject' => 'Other subject']);

        $this->actingAs($this->readyUser($mine));
        $this->getJson('/api/attendance/classes')->assertOk()->assertJsonCount(1, 'data');
        $this->putJson("/api/attendance/classes/{$class->id}/grades/{$student->id}", ['midterm' => 12])->assertOk();
        $this->get("/api/attendance/classes/{$class->id}/export")->assertOk();

        // Lets a student scan again in their own class, not in another lecturer's.
        $own = $this->postJson("/api/attendance/classes/{$class->id}/sessions", ['kind' => 'makeup', 'kind_note' => 'Holiday'])->assertOk()->json('data.id');
        $this->putJson("/api/attendance/sessions/{$own}/students/{$student->id}/rescan", ['allow' => true])->assertOk()->assertJsonPath('data.students.0.can_rescan', true);
        $theirs = $others->sessions()->create(['date' => '2026-12-14', 'starts_at' => now(), 'ends_at' => now()->addHour(), 'opened_at' => now(), 'code' => 'other-code', 'secret' => 'x']);
        $this->putJson("/api/attendance/sessions/{$theirs->id}/students/{$student->id}/rescan", ['allow' => true])->assertNotFound();

        $this->getJson("/api/attendance/classes/{$others->id}/grades")->assertNotFound();
        $this->get("/api/attendance/classes/{$others->id}/export")->assertNotFound();
        $this->putJson("/api/attendance/classes/{$others->id}/grades/{$student->id}", ['midterm' => 12])->assertNotFound();
        $this->putJson("/api/attendance/classes/{$others->id}/grade-max", config('attendance.grade_max'))->assertNotFound();
        $this->postJson("/api/attendance/classes/{$others->id}/sessions/by-hand", ['date' => '2026-12-14'])->assertNotFound();
        $this->postJson("/api/attendance/classes/{$class->id}/students", ['student_code' => $student->student_code])->assertForbidden();
        $this->getJson('/api/attendance/lecturers')->assertForbidden();
        $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertForbidden();
        $this->putJson("/api/attendance/classes/{$class->id}/students/{$student->id}/note", ['admin_note' => 'x'])->assertForbidden();
    }

    /** An account whose lecturer was deleted must see nothing, not everything. */
    public function test_a_lecturer_account_without_its_lecturer_sees_no_class(): void
    {
        $lecturer = $this->lecturer();
        $class = $this->createClass();
        $user = $this->readyUser($lecturer);
        $lecturer->delete();
        $this->actingAs($user)->getJson('/api/attendance/classes')->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/attendance/classes/{$class->id}")->assertNotFound();
    }

    public function test_e_grade_follows_the_marks_and_the_typed_scores(): void
    {
        $student = $this->student(['name_en' => 'Chan Bopha']);
        $class = $this->createClass();
        $this->giveMarks($class, $student, ['present', 'present', 'present', 'excused']); // 3.5 / 4 = 8.75
        $save = fn (array $scores) => $this->actingAs($this->admin)->putJson("/api/attendance/classes/{$class->id}/grades/{$student->id}", $scores);

        $save(['homework_1' => 8, 'homework_2' => 9, 'assignment' => 12, 'midterm' => 13, 'final' => 40])->assertOk()
            ->assertJsonPath('data.attendance', 8.75)->assertJsonPath('data.homework', 8.5)->assertJsonPath('data.total', 82.25)->assertJsonPath('data.passed', true);
        $save(['attendance' => 10])->assertJsonPath('data.total', 83.5);     // typed over the counted one
        $save(['attendance' => null])->assertJsonPath('data.total', 82.25);  // and back
        $save(['final' => 51])->assertStatus(422);
        $save(['final' => 5])->assertJsonPath('data.passed', false)->assertJsonPath('data.letter', 'F');

        $file = $this->actingAs($this->admin)->get("/api/attendance/classes/{$class->id}/export")->assertOk()->assertDownload();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($file->baseResponse->getFile()->getPathname()));
        // One file: the attendance list, then the E-Grade with its own logo, merged cells and upright page.
        $workbook = (string) $zip->getFromName('xl/workbook.xml');
        $attendance = html_entity_decode((string) $zip->getFromName('xl/worksheets/sheet1.xml'), ENT_QUOTES);
        $sheet = html_entity_decode((string) $zip->getFromName('xl/worksheets/sheet2.xml'), ENT_QUOTES);
        $types = (string) $zip->getFromName('[Content_Types].xml');
        $zip->close();
        $this->assertMatchesRegularExpression('/name="Attendance".*name="E-Grade"/s', $workbook);
        $this->assertStringContainsString("Students' Attendance Sheet", $attendance);
        $this->assertStringContainsString('orientation="landscape"', $attendance);
        $this->assertStringContainsString('orientation="portrait"', $sheet);
        $this->assertStringContainsString('<mergeCell ref="D3:N3"/>', $sheet);
        foreach ([1, 2] as $n) {
            $this->assertSame(1, substr_count($types, "/xl/drawings/drawing{$n}.xml"));
        }
        foreach (['OFFICIAL E-GRADE', 'Subject: Reading Skill 1', 'Time: 5:30 - 8:30 PM', 'CHAN BOPHA', 'Dean / Associate Dean', '<v>47.25</v>', 't="str"><f>IF(O9>=50,"Pass","Fail")</f><v>Fail</v>'] as $text) {
            $this->assertStringContainsString($text, $sheet);
        }
    }

    public function test_a_lecturer_splits_the_100_marks_of_their_class(): void
    {
        $lecturer = $this->lecturer();
        $student = $this->student();
        $class = $this->createClass($lecturer);
        $other = $this->createClass($lecturer, ['subject' => 'Another subject']);
        $this->giveMarks($class, $student, ['present', 'present', 'present', 'excused']); // 8.75 out of 10
        $this->actingAs($this->readyUser($lecturer));
        $url = "/api/attendance/classes/{$class->id}";
        $split = ['attendance' => 20, 'homework' => 20, 'assignment' => 0, 'midterm' => 20, 'final' => 40];

        $this->putJson("{$url}/grades/{$student->id}", ['homework_1' => 8, 'midterm' => 15, 'final' => 40])->assertOk()->assertJsonPath('data.total', 71.75);
        // Never under or over 100, and never less than a score already typed.
        $this->putJson("{$url}/grade-max", ['final' => 39] + $split)->assertUnprocessable()->assertJsonValidationErrors('total');
        $this->putJson("{$url}/grade-max", ['final' => 41] + $split)->assertUnprocessable()->assertJsonValidationErrors('total');
        $this->putJson("{$url}/grade-max", ['final' => 39, 'midterm' => 21] + $split)->assertUnprocessable()->assertJsonValidationErrors('final');
        $this->putJson("{$url}/grade-max", ['homework' => 7, 'midterm' => 33] + $split)->assertUnprocessable()->assertJsonValidationErrors('homework');
        $this->putJson("{$url}/grade-max", ['attendance' => -5, 'midterm' => 45] + $split)->assertUnprocessable()->assertJsonValidationErrors('attendance');
        $this->assertNull($class->refresh()->grade_max);

        // Attendance now counts for 20: 17.5 + 8 + 15 + 40. The attendance score itself stays out of 10.
        $this->putJson("{$url}/grade-max", $split)->assertOk()->assertJsonPath('data.max', $split)
            ->assertJsonPath('data.students.0.attendance', 17.5)->assertJsonPath('data.students.0.attendance_score', 8.75)->assertJsonPath('data.students.0.total', 80.5);
        $this->putJson("{$url}/grades/{$student->id}", ['midterm' => 21])->assertUnprocessable();
        $this->putJson("{$url}/grades/{$student->id}", ['homework_1' => 20])->assertOk()->assertJsonPath('data.total', 92.5);
        $this->getJson("/api/attendance/classes/{$other->id}/grades")->assertJsonPath('data.max', config('attendance.grade_max'));

        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($this->get("{$url}/export")->assertOk()->baseResponse->getFile()->getPathname()));
        $sheet = (string) $zip->getFromName('xl/worksheets/sheet2.xml');
        $zip->close();
        foreach (['G8' => 20, 'K8' => 20, 'L8' => 0, 'M8' => 20, 'N8' => 40, 'O8' => 100] as $cell => $max) {
            $this->assertMatchesRegularExpression('/<c r="'.$cell.'"[^>]*><v>'.$max.'<\/v>/', $sheet);
        }
        $this->actingAs($this->admin)->getJson("/api/attendance/report-cards?class_id={$class->id}")->assertOk()
            ->assertJsonPath('data.0.subjects.0.max', $split)->assertJsonPath('data.0.subjects.0.total', 92.5);
    }

    public function test_the_lecturer_list_import_makes_accounts_and_classes_once(): void
    {
        $faculty = Faculty::create(['code' => 'FAHL', 'name_en' => 'Faculty of Arts']);
        $tesol = Major::firstOrCreate(['code' => 'TESOLX'], ['name_en' => 'TESOLX', 'faculty_id' => $faculty->id]);
        $comm = Major::firstOrCreate(['code' => 'COMMX'], ['name_en' => 'COMMX', 'faculty_id' => $faculty->id]);
        $a = $this->student(['major_id' => $tesol->id]);
        $b = $this->student(['major_id' => $comm->id]);
        $this->student(['major_id' => Major::create(['code' => 'OTHERX', 'name_en' => 'OTHERX', 'faculty_id' => $faculty->id])->id]); // another major
        $csv = "ID,Name,Phone,Major,Subject,Campus,Batch,Year,Semester,Shift,Day,Time,Room\n"
            ."L010,KEO SOPHEA,012345678,TESOLX + COMMX,Reading Skill 1,Main,B24,I,1,Evening,MON,5:30 - 8:30 PM,203\n"
            ."L010,KEO SOPHEA,012345678,TESOLX,Writing,Main,B24,1,1,EVE,TUE,,204\n"
            ."L011,LIM VANNA,,TESOLX,Grammar,Main,B24,1,1,EVE,Someday,5:30 - 8:30 PM,205\n";
        $import = fn (bool $dry) => $this->actingAs($this->admin)->post('/api/attendance/lecturers/import', [
            'file' => UploadedFile::fake()->createWithContent('list.csv', $csv), 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31', 'dry_run' => $dry ? 1 : 0,
        ], ['Accept' => 'application/json'])->assertOk();

        $import(true)->assertJsonPath('lecturers_created', 2)->assertJsonPath('classes_created', 2)->assertJsonCount(1, 'problems');
        $this->assertSame(0, AttendanceClass::count());
        $this->assertSame(0, Lecturer::where('code', 'L010')->count());
        // Without dates the academic calendar decides; here it is still empty.
        $noDates = fn () => $this->post('/api/attendance/lecturers/import', ['file' => UploadedFile::fake()->createWithContent('list.csv', $csv), 'dry_run' => 1], ['Accept' => 'application/json'])->assertOk();
        $noDates()->assertJsonPath('classes_created', 0)->assertJsonCount(3, 'problems');
        $this->term();
        $noDates()->assertJsonPath('classes_created', 2)->assertJsonCount(1, 'problems');

        $import(false)->assertJsonPath('accounts_created', 2)->assertJsonPath('classes_created', 2);
        $import(false)->assertJsonPath('lecturers_created', 0)->assertJsonPath('classes_created', 0)->assertJsonPath('classes_updated', 2);
        $this->assertSame(2, AttendanceClass::count());

        $reading = AttendanceClass::where('subject', 'Reading Skill 1')->firstOrFail();
        $this->assertSame([1], $reading->weekdays);
        $this->assertEqualsCanonicalizing([$a->id, $b->id], $reading->students()->pluck('students.id')->all());
        $writing = AttendanceClass::where('subject', 'Writing')->firstOrFail(); // no time: the shift's usual time
        $this->assertSame(['17:30', '20:30'], [substr($writing->start_time, 0, 5), substr($writing->end_time, 0, 5)]);
        $this->assertSame([$a->id], $writing->students()->pluck('students.id')->all());
        auth('web')->logout();
        $this->signIn('L010', '123')->assertOk();
    }

    public function test_the_import_reads_the_office_headings_and_its_own_template(): void
    {
        $this->term();
        $csv = "ID,Lecturer Name,Contact #,Teaching Date,Teaching Shift,Teaching Hours,Room Number,Batch,Year,Semester,Subject,Campus\n"
            ."L020,MEAS RITH,012000111,MON,Evening,5:30 - 8:30 PM,301,B24,1,1,Reading,Main\n";
        $this->actingAs($this->admin)->post('/api/attendance/lecturers/import', ['file' => UploadedFile::fake()->createWithContent('list.csv', $csv), 'dry_run' => 0], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('classes_created', 1)->assertJsonCount(0, 'problems');
        $class = AttendanceClass::with('lecturer')->firstOrFail();
        $this->assertSame(['012000111', '301', [1], '17:30'], [$class->lecturer->phone, $class->room, $class->weekdays, substr($class->start_time, 0, 5)]);
        $this->get('/api/attendance/lecturers/template')->assertOk();
    }

    public function test_a_student_downloads_their_report_three_times_on_a_phone_that_checked_in(): void
    {
        $student = $this->student();
        $class = $this->createClass($this->lecturer());
        $this->giveMarks($class, $student, ['present', 'late']);
        $phone = $this->postJson('/api/public/attendance/sign-in', ['student_code' => $student->student_code, 'password' => '123'])->assertOk()->json('data.token');
        $headers = ['Authorization' => "Bearer {$phone}"];

        $this->getJson('/api/public/attendance/report')->assertStatus(401);
        $this->getJson('/api/public/attendance/report', $headers)->assertStatus(403)->assertJsonPath('reason', 'scan_first');
        AttendanceDevice::query()->update(['last_used_at' => now()]);

        $this->getJson('/api/public/attendance/report', $headers)->assertOk()->assertJsonPath('downloads_left', 3)
            ->assertJsonPath('data.subjects.0.totals.present', 1)->assertJsonPath('data.subjects.0.lecturer', 'SOK DARA')
            ->assertJsonPath('sessions_total', 30)->assertJsonPath('absence_rules.3', ['from' => 16, 'key' => 'retake_course']);
        foreach ([2, 1, 0] as $left) {
            $this->postJson('/api/public/attendance/report/download', [], $headers)->assertOk()->assertJsonPath('downloads_left', $left);
        }
        $this->postJson('/api/public/attendance/report/download', [], $headers)->assertStatus(422)->assertJsonPath('reason', 'download_limit');
        $this->getJson('/api/public/attendance/report', $headers)->assertOk(); // still on screen

        // The office: no limit, one student or the whole class.
        $this->actingAs($this->admin)->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('terms', [['year_level' => 1, 'semester' => 1]]);
        $this->getJson("/api/attendance/report-cards?class_id={$class->id}")->assertOk()->assertJsonCount(1, 'data');
    }

    public function test_the_office_adds_edits_and_turns_off_a_lecturer(): void
    {
        $url = '/api/attendance/lecturers';
        $data = ['code' => 'L050', 'name_en' => 'NEW LECTURER', 'phone' => '012345678'];
        $this->actingAs($this->admin)->postJson($url, $data)->assertCreated();
        $this->postJson($url, $data)->assertStatus(422)->assertJsonValidationErrors('code');
        $lecturer = Lecturer::where('code', 'L050')->firstOrFail();
        $user = $this->readyUser($lecturer);

        $this->putJson("{$url}/{$lecturer->id}", [...$data, 'name_en' => 'BETTER NAME', 'is_active' => false])->assertOk();
        $this->assertSame('BETTER NAME', $user->refresh()->name);
        $this->assertFalse((bool) $user->is_active);
        $this->putJson("{$url}/{$lecturer->id}", [...$data, 'is_active' => true])->assertOk();
        $this->assertTrue((bool) $user->refresh()->is_active);

        $this->actingAs($user)->postJson($url, [...$data, 'code' => 'L051'])->assertForbidden();
        $this->putJson("{$url}/{$lecturer->id}", [...$data, 'is_active' => true])->assertForbidden();
    }

    public function test_a_lecturer_sees_the_calendar_of_the_batches_they_teach_only(): void
    {
        $other = Batch::create(['code' => 'B99', 'name_en' => 'Batch 99']);
        $lecturer = $this->lecturer();
        $this->createClass($lecturer);
        $date = fn (string $kind, array $more = []) => AcademicEvent::create([
            'batch_id' => $this->batch->id, 'year_level' => 1, 'semester' => 1, 'study' => '', 'intake' => 0, 'kind' => $kind,
            'phase' => '', 'sitting' => 0, 'title' => $kind, 'date' => '2027-01-05', ...$more,
        ])->id;
        $shown = [
            $date('term', ['phase' => 'start']), $date('term', ['phase' => 'end']),
            $date('makeup', ['phase' => 'start']), $date('result', ['study' => 'weekday']),
        ];
        $date('staff');
        $date('exam');
        $date('admission', ['sitting' => 1]);
        $date('result', ['study' => 'weekend']);         // the class meets on Mondays
        $date('result', ['semester' => 2]);              // not the semester they teach
        $date('result', ['batch_id' => $other->id]);     // not their batch

        $office = $this->actingAs($this->admin)->getJson('/api/academic-calendar')->assertOk();
        $this->assertCount(10, $office->json('data'));

        $data = $this->actingAs($this->readyUser($lecturer))->getJson('/api/academic-calendar')->assertOk();
        $this->assertEqualsCanonicalizing($shown, array_column($data->json('data'), 'id'));
        $this->assertSame([$this->batch->id], array_column($data->json('batches'), 'id'));

        // A lecturer with no classes sees no batch dates.
        $new = $this->lecturer('L002', 'CHAN SOPHEA');
        $this->actingAs($this->readyUser($new))->getJson('/api/academic-calendar')->assertOk()->assertJsonCount(0, 'data');
    }

    public function test_a_lecturer_uploads_their_own_photo(): void
    {
        config(['students.photo_disk' => 'public']);
        Storage::fake('public');
        $lecturer = $this->lecturer();
        $user = $this->readyUser($lecturer);
        $send = fn (int $width, int $height) => $this->post('/api/lecturer/photo', ['photo' => UploadedFile::fake()->image('me.jpg', $width, $height)], ['Accept' => 'application/json']);

        $this->actingAs($user);
        $this->post('/api/lecturer/photo', ['photo' => UploadedFile::fake()->create('me.pdf', 10, 'application/pdf')], ['Accept' => 'application/json'])->assertStatus(422);
        $send(300, 300)->assertOk(); // a profile picture: no ID card size rule
        $first = $lecturer->refresh()->photo_path;
        Storage::disk('public')->assertExists($first);
        $this->assertNotNull($this->getJson('/api/user')->json('avatarUrl'));

        $send(300, 300)->assertOk();
        Storage::disk('public')->assertMissing($first);
        Storage::disk('public')->assertExists($lecturer->refresh()->photo_path);

        $this->actingAs($this->admin);
        $send(300, 300)->assertForbidden(); // the office is no lecturer
    }

    public function test_sending_to_a_parent_saves_the_telegram_and_records_who_and_when(): void
    {
        $student = $this->student();
        $lecturer = $this->lecturer();
        $class = $this->createClass($lecturer);
        $url = "/api/attendance/report-cards/{$student->id}/sends";
        // Report cards go out through the bot; the parent has already written to it.
        config(['services.telegram.bot_token' => 'test-token']);
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true, 'result' => ['username' => 'kim_bot']])]);
        TelegramContact::create(['chat_id' => 77, 'username' => 'sok_parent']);
        $send = fn (array $more = []) => $this->post($url, ['parent_telegram' => '@sok_parent', 'year_level' => 1, 'semester' => 1, 'file' => UploadedFile::fake()->create('a.pdf', 10, 'application/pdf'), ...$more], ['Accept' => 'application/json']);
        $find = fn () => $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk();

        $this->actingAs($this->admin);
        $find()->assertJsonPath('parent_telegram', null)->assertJsonPath('sends', [])->assertJsonMissingPath('data.0.student.parent_telegram');
        $send(['parent_telegram' => 'not a contact!'])->assertStatus(422);
        $send()->assertOk()->assertJsonPath('data.0.kind', 'report')->assertJsonPath('data.0.sent_by', $this->admin->name);
        $send(['attendance_class_id' => $class->id])->assertOk();

        $find()->assertJsonPath('parent_telegram', '@sok_parent')->assertJsonCount(2, 'sends')
            ->assertJsonPath('sends.0.kind', 'attendance')->assertJsonPath('sends.0.subject', 'Reading Skill 1')
            ->assertJsonPath('sends.0.sent_at', now()->toIso8601String());

        $this->actingAs($this->readyUser($lecturer));
        $send()->assertForbidden();
        $this->assertDatabaseCount('parent_sends', 2);
    }

    public function test_a_report_card_reaches_only_a_parent_who_contacted_the_bot(): void
    {
        config(['services.telegram.bot_token' => 'test-token']);
        $status = 200;
        Http::fake(function () use (&$status) {
            return Http::response(['ok' => $status === 200, 'result' => ['username' => 'kim_bot']], $status);
        });
        $student = $this->student(['name_en' => 'SOK DARA']);
        $send = fn () => $this->actingAs($this->admin)->post("/api/attendance/report-cards/{$student->id}/sends", [
            'parent_telegram' => '012 345 678', 'year_level' => 1, 'semester' => 1, 'file' => UploadedFile::fake()->create('a.pdf', 10, 'application/pdf'),
        ], ['Accept' => 'application/json']);
        $webhook = fn (array $message, ?string $secret = null) => $this->postJson('/api/telegram/webhook', ['message' => [
            'chat' => ['id' => 555, 'type' => 'private'], 'from' => ['id' => 555, 'first_name' => 'Parent'], ...$message,
        ]], ['X-Telegram-Bot-Api-Secret-Token' => $secret ?? app(ParentBot::class)->webhookSecret()]);

        $send()->assertStatus(422)->assertJsonValidationErrorFor('parent_telegram');
        $webhook(['text' => '/start'], 'wrong')->assertForbidden();
        // Someone else's forwarded contact card is not proof of the number.
        $webhook(['contact' => ['phone_number' => '+85512345678', 'user_id' => 999]])->assertNoContent();
        $send()->assertStatus(422);
        $this->assertDatabaseCount('parent_sends', 0);

        $webhook(['contact' => ['phone_number' => '+85512345678', 'user_id' => 555]])->assertNoContent();
        $status = 403; // blocked the bot
        $send()->assertStatus(422);
        $this->assertDatabaseCount('parent_sends', 0);

        $status = 200;
        $send()->assertOk();
        Http::assertSent(fn ($request) => str_ends_with($request->url(), '/sendDocument')
            && str_contains($request->body(), 'filename="SOK DARA '.$student->student_code.'.pdf"') && str_contains($request->body(), '555'));
        $this->assertDatabaseCount('parent_sends', 1);
    }

    public function test_a_disabled_class_leaves_the_lecturers_list_until_enabled(): void
    {
        $lecturer = $this->lecturer();
        $class = $this->createClass($lecturer);
        $url = "/api/attendance/classes/{$class->id}";

        $this->actingAs($this->admin)->putJson("{$url}/disabled", ['disabled' => true])->assertOk();
        $this->postJson("{$url}/sessions")->assertStatus(422);
        $this->actingAs($this->readyUser($lecturer))->getJson($url)->assertNotFound();
        $this->putJson("{$url}/disabled", ['disabled' => false])->assertForbidden();

        $this->actingAs($this->admin)->putJson("{$url}/disabled", ['disabled' => false])->assertOk();
        $this->actingAs($this->readyUser($lecturer))->getJson($url)->assertOk();
    }

    public function test_only_a_lecturer_with_no_class_can_be_deleted_with_their_sign_in(): void
    {
        $lecturer = $this->lecturer();
        $url = "/api/attendance/lecturers/{$lecturer->id}";
        $class = AttendanceClass::create([
            'subject' => 'Accounting', 'lecturer_id' => $lecturer->id, 'year_level' => 1, 'semester' => 1, 'late_after_minutes' => 15, 'campus_id' => $this->campus->id,
            'batch_id' => $this->batch->id, 'shift_id' => $this->shift->id, 'weekdays' => [1],
            'start_time' => '18:00', 'end_time' => '20:30', 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-01',
        ]);

        $this->actingAs($this->readyUser($lecturer))->deleteJson($url)->assertForbidden();
        $this->actingAs($this->admin)->deleteJson($url)->assertStatus(422);
        $this->assertModelExists($lecturer);

        $this->deleteJson("/api/attendance/classes/{$class->id}")->assertNoContent();
        // Attendance taken in the deleted class keeps its lecturer.
        $class = AttendanceClass::withTrashed()->findOrFail($class->id);
        $session = $class->sessions()->create(['date' => '2026-12-14', 'code' => 'KEEP01', 'secret' => 'x', 'starts_at' => '2026-12-14 18:00', 'ends_at' => '2026-12-14 20:30']);
        $this->deleteJson($url)->assertStatus(422);
        $session->delete();

        $this->deleteJson($url)->assertNoContent();
        $this->assertModelMissing($lecturer);
        $this->assertDatabaseMissing('users', ['id' => $lecturer->user_id]);
    }
}
