<?php

namespace Tests\Feature;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceDevice;
use App\Models\Attendance\AttendanceSession;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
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

    public function test_a_lecturer_signs_in_with_their_id_and_must_choose_a_password_first(): void
    {
        $this->lecturer();
        $this->signIn('l001', '123')->assertOk();
        $this->assertAuthenticated('web');

        $this->getJson('/api/user')->assertOk()->assertJsonPath('must_change_password', true)->assertJsonPath('is_lecturer', true);
        $this->getJson('/api/attendance/classes')->assertForbidden();

        $change = fn (string $current, string $new) => $this->putJson('/api/user/password', ['current_password' => $current, 'password' => $new, 'password_confirmation' => $new]);
        $change('wrong', 'my-own-pass')->assertStatus(422)->assertJsonValidationErrors('current_password');
        $change('123', 'short')->assertStatus(422)->assertJsonValidationErrors('password');
        $change('123', 'my-own-pass')->assertOk();
        $this->getJson('/api/attendance/classes')->assertOk();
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
        $this->putJson("/api/attendance/classes/{$class->id}/schedule", ['weekdays' => [3, 2], 'start_time' => '18:00', 'end_time' => '21:00', 'room' => '204'])
            ->assertOk()->assertJsonPath('data.weekdays', [2, 3])->assertJsonPath('data.room', '204');
        $this->get("/api/attendance/classes/{$class->id}/export")->assertOk();

        $this->getJson("/api/attendance/classes/{$others->id}/grades")->assertNotFound();
        $this->get("/api/attendance/classes/{$others->id}/export")->assertNotFound();
        $this->putJson("/api/attendance/classes/{$others->id}/grades/{$student->id}", ['midterm' => 12])->assertNotFound();
        $this->putJson("/api/attendance/classes/{$others->id}/grade-max", config('attendance.grade_max'))->assertNotFound();
        $this->putJson("/api/attendance/classes/{$others->id}/schedule", ['weekdays' => [2], 'start_time' => '18:00', 'end_time' => '21:00'])->assertNotFound();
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
            ."L010,KEO SOPHEA,012345678,TESOLX + COMMX,Reading Skill 1,Main,B24,I,1,Evening,\"MON, WED\",5:30 - 8:30 PM,203\n"
            ."L010,KEO SOPHEA,012345678,TESOLX,Writing,Main,B24,1,1,EVE,TUE,,204\n"
            ."L011,LIM VANNA,,TESOLX,Grammar,Main,B24,1,1,EVE,Someday,5:30 - 8:30 PM,205\n";
        $import = fn (bool $dry) => $this->actingAs($this->admin)->post('/api/attendance/lecturers/import', [
            'file' => UploadedFile::fake()->createWithContent('list.csv', $csv), 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31', 'dry_run' => $dry ? 1 : 0,
        ], ['Accept' => 'application/json'])->assertOk();

        $import(true)->assertJsonPath('lecturers_created', 2)->assertJsonPath('classes_created', 2)->assertJsonCount(1, 'problems');
        $this->assertSame(0, AttendanceClass::count());
        $this->assertSame(0, Lecturer::where('code', 'L010')->count());

        $import(false)->assertJsonPath('accounts_created', 2)->assertJsonPath('classes_created', 2);
        $import(false)->assertJsonPath('lecturers_created', 0)->assertJsonPath('classes_created', 0)->assertJsonPath('classes_updated', 2);
        $this->assertSame(2, AttendanceClass::count());

        $reading = AttendanceClass::where('subject', 'Reading Skill 1')->firstOrFail();
        $this->assertSame([1, 3], $reading->weekdays);
        $this->assertEqualsCanonicalizing([$a->id, $b->id], $reading->students()->pluck('students.id')->all());
        $writing = AttendanceClass::where('subject', 'Writing')->firstOrFail(); // no time: the shift's usual time
        $this->assertSame(['17:30', '20:30'], [substr($writing->start_time, 0, 5), substr($writing->end_time, 0, 5)]);
        $this->assertSame([$a->id], $writing->students()->pluck('students.id')->all());
        auth('web')->logout();
        $this->signIn('L010', '123')->assertOk();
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
            ->assertJsonPath('data.subjects.0.totals.present', 1)->assertJsonPath('data.subjects.0.lecturer', 'SOK DARA');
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

    public function test_a_lecturer_changes_their_own_name_and_phone_only(): void
    {
        $lecturer = $this->lecturer();
        $other = $this->lecturer('L002', 'OTHER ONE');
        $user = $this->readyUser($lecturer);
        $url = '/api/attendance/my-info';

        $this->actingAs($user)->getJson($url)->assertOk()->assertExactJson(['data' => ['code' => 'L001', 'name_en' => 'SOK DARA', 'name_kh' => null, 'phone' => null]]);
        $this->putJson($url, ['name_en' => 'SOK DARA RITH', 'name_kh' => 'សុខ', 'phone' => '012345678', 'code' => 'L999', 'is_active' => false, 'user_id' => $other->user_id, 'id' => $other->id])->assertOk();
        $lecturer->refresh();
        $this->assertSame(['SOK DARA RITH', '012345678', 'L001', $user->id], [$lecturer->name_en, $lecturer->phone, $lecturer->code, $lecturer->user_id]);
        $this->assertTrue($lecturer->is_active);
        $this->assertSame('SOK DARA RITH', $user->refresh()->name);
        $this->assertSame('OTHER ONE', $other->refresh()->name_en);
        $this->putJson($url, ['name_en' => ''])->assertStatus(422);

        $this->actingAs($this->admin)->getJson($url)->assertForbidden();
        $this->putJson($url, ['name_en' => 'X'])->assertForbidden();
    }
}
