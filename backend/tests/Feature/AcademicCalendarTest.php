<?php

namespace Tests\Feature;

use App\Models\Attendance\AcademicEvent;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceTerm;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\AcademicCalendarImporter;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class AcademicCalendarTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private const ROWS = [
        'B21 Y4S1 WD Start,07/20/2026', 'B21 Y4S1 WD End,10/30/2026', 'B21 Y4S1 WD MU Start,11/02/2026', 'B21 Y4S1 WD MU End,11/13/2006',
        'B20 Y5S1 WD Start,06/08/2026', 'B20 Y5S1 WD End,06/18/2026', 'B20 Y5S1 WD MU Start,09/21/2026', 'B20 Y5S1 WD MK End,10/02/2026',
        'B24 Y1S1 (1) WD Start,10/26/2026', 'B24 Y1S1 (1) WD End,02/15/2026', 'B24 Y1S1 (1) WD MU Start,02/08/2027', 'B24 Y1S1 (1) WD MU End,02/26/2027',
        'B24 Y1S1 (2) WD Start,12/07/2026', 'B24 Y1S1 (2) WD End,03/19/2027',
        'B22 Y3S1 WD Start,08/17/2026', 'B22 Y3S1 WD End,11/27/2026', 'B22 Y3S1 WK Start,08/22/2026', 'B22 Y3S1 WK End,11/29/2026',
        'B22 Y3S1 S1 Exam,01/16/2027', 'Egrade Submission,12/13/2026',
    ];

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        foreach (['B20', 'B21', 'B22', 'B24'] as $code) {
            Batch::firstOrCreate(['code' => $code], ['name_en' => $code]);
        }
    }

    private function upload(array $more = [])
    {
        $file = UploadedFile::fake()->createWithContent('calendar.csv', implode("\n", ['Subject,Start Date', ...self::ROWS]));

        return $this->actingAs($this->admin)->post('/api/academic-calendar/import', ['file' => $file, ...$more], ['Accept' => 'application/json']);
    }

    public function test_subject_lines_are_understood_with_their_spelling_mistakes(): void
    {
        $cases = [
            'B22 Y3S1 WD-WUEnd' => ['makeup', 'end', 'weekday', 0],
            'B22 Y3S2 S2 Annouce Admi' => ['admission_notice', '', '', 2],
            'B21 Y4S1 S1 Result App Start' => ['appeal', 'start', '', 1],
            'B22 Y3S2 S1 Announce Result' => ['result', '', '', 1],
            'S2- Exampaper Reeievce' => ['staff', '', '', 2],
            'B24 Y1 S2 WKStart' => ['term', 'start', 'weekend', 0],
            'B24 Y1S1 S2 S2 Exam' => ['exam', '', '', 2],
        ];
        foreach ($cases as $text => $expected) {
            $p = AcademicCalendarImporter::parse($text);
            $this->assertSame($expected, [$p['kind'], $p['phase'], $p['study'], $p['sitting']], $text);
        }
        $this->assertSame([24, 1, 2], (function () {
            $p = AcademicCalendarImporter::parse('B24 Y1S2 S1 Exam');

            return [(int) substr($p['batch_code'], 1), $p['year_level'], $p['semester']];
        })());
    }

    public function test_wrong_dates_are_shown_and_must_be_confirmed(): void
    {
        $issues = $this->upload(['dry_run' => 1])->assertOk()->json('issues');
        $this->assertSame(['2026-11-13', '2026-09-18', '2027-02-05'], array_column($issues, 'suggestion'));
        $this->assertSame(0, AcademicEvent::count());

        $this->upload()->assertStatus(422);
        $this->assertSame(0, AcademicEvent::count());

        $fixes = array_column($issues, 'suggestion', 'row');
        $this->upload(['fixes' => $fixes])->assertOk();
        $this->assertSame(count(self::ROWS), AcademicEvent::count());
        // The row without a batch belongs to the one above it.
        $this->assertDatabaseHas('academic_events', ['title' => 'Egrade Submission', 'batch_id' => Batch::where('code', 'B22')->value('id'), 'kind' => 'staff']);
        // Weekday, weekend and both intakes each get their own semester dates.
        $this->assertSame(6, AttendanceTerm::count());

        // Importing again replaces, never duplicates.
        $this->upload(['fixes' => $fixes])->assertOk();
        $this->assertSame(count(self::ROWS), AcademicEvent::count());
        $this->assertSame(6, AttendanceTerm::count());
    }

    public function test_classes_get_the_dates_of_their_batch_and_follow_corrections(): void
    {
        $this->upload(['fixes' => array_column($this->upload(['dry_run' => 1])->json('issues'), 'suggestion', 'row')])->assertOk();
        $campus = Campus::firstOrCreate(['code' => 'TK', 'name_en' => 'Toul Kork']);
        $shift = Shift::firstOrCreate(['code' => 'EVE', 'name_en' => 'Evening']);
        $input = fn (string $batch, array $days) => [
            'campus_id' => $campus->id, 'batch_id' => Batch::where('code', $batch)->value('id'), 'shift_id' => $shift->id,
            'year_level' => $batch === 'B24' ? 1 : 3, 'semester' => 1, 'subject' => 'Writing '.$batch.implode($days),
            'weekdays' => $days, 'start_time' => '17:30', 'end_time' => '20:30',
        ];
        $create = function (array $data, string $from, string $to) {
            $id = $this->actingAs($this->admin)->postJson('/api/attendance/classes', [...$data, 'starts_on' => $from, 'ends_on' => $to, 'allow_clash' => true])->assertCreated()->json('data.id');

            return AttendanceClass::findOrFail($id);
        };
        $weekday = $create($input('B22', [1]), '2026-08-17', '2026-11-27');
        $weekend = $create($input('B22', [6]), '2026-08-22', '2026-11-29');
        $this->assertSame('weekday', AttendanceTerm::findOrFail($weekday->attendance_term_id)->study);
        $this->assertSame('weekend', AttendanceTerm::findOrFail($weekend->attendance_term_id)->study);

        $event = AcademicEvent::where('title', 'B22 Y3S1 WD End')->firstOrFail();
        $this->putJson("/api/academic-calendar/{$event->id}", [...$event->toRow(), 'study' => 'weekday', 'phase' => 'end', 'date' => '2026-12-04'])->assertOk();
        $this->assertSame('2026-12-04', $weekday->refresh()->ends_on->format('Y-m-d'));
        $this->assertSame('2026-11-29', $weekend->refresh()->ends_on->format('Y-m-d'));
        // Batch dates are changed in the calendar only.
        $this->deleteJson("/api/attendance/terms/{$weekday->attendance_term_id}")->assertStatus(422);
    }

    public function test_a_student_sees_only_their_batch_and_no_internal_dates(): void
    {
        $this->upload(['fixes' => array_column($this->upload(['dry_run' => 1])->json('issues'), 'suggestion', 'row')])->assertOk();
        $shift = Shift::firstOrCreate(['code' => 'WKD', 'name_en' => 'Weekend']);
        Student::factory()->create(['student_code' => '0012345', 'batch_id' => Batch::where('code', 'B22')->value('id'), 'shift_id' => $shift->id, 'name_en' => 'SOK DARA', 'name_kh' => 'សុខ ដារ៉ា', 'status' => 'active']);
        app('auth')->forgetGuards();

        $data = $this->postJson('/api/public/academic-calendar/lookup', ['student_code' => '0012345', 'password' => '123'])->assertOk()->json('data');
        $this->assertSame(['B22', 'weekend'], [$data['batch'], $data['study']]);
        $this->assertSame(['B22 Y3S1 WK Start', 'B22 Y3S1 WK End'], array_column($data['events'], 'title'));
        $this->assertStringNotContainsString('SOK DARA', json_encode($data));
        $this->postJson('/api/public/academic-calendar/lookup', ['student_code' => '999', 'password' => '123'])->assertStatus(422);
        $this->getJson('/api/academic-calendar')->assertUnauthorized();
    }

    public function test_three_wrong_passwords_lock_a_student_until_the_office_opens_it(): void
    {
        Student::factory()->create(['student_code' => '0012345', 'batch_id' => Batch::where('code', 'B22')->value('id')]);
        $signIn = fn (string $password) => $this->postJson('/api/public/academic-calendar/lookup', ['student_code' => '0012345', 'password' => $password]);
        $change = fn (string $current, string $new) => $this->postJson('/api/public/academic-calendar/password', ['student_code' => '0012345', 'current_password' => $current, 'password' => $new]);

        $change('123', '123')->assertStatus(422);
        $change('123', 'my-own-1')->assertOk();
        $signIn('123')->assertStatus(422);
        $signIn('nope')->assertStatus(422);
        $signIn('nope')->assertStatus(423);
        $signIn('my-own-1')->assertStatus(423); // the right one no longer opens it
        $this->getJson('/api/student-accounts')->assertUnauthorized();

        $this->actingAs($this->admin)->getJson('/api/student-accounts')->assertOk()->assertJsonPath('data.0.locked', true);
        $this->putJson('/api/student-accounts/0012345', ['action' => 'unlock'])->assertOk()->assertJsonPath('data.locked', false);
        $signIn('my-own-1')->assertOk();
        $this->actingAs($this->admin)->putJson('/api/student-accounts/0012345', ['action' => 'reset'])->assertOk();
        $signIn('123')->assertOk()->assertJsonPath('data.default_password', true);
    }

    public function test_a_student_sees_the_dates_of_their_own_batch_year_and_semester(): void
    {
        $batch = fn (string $code) => Batch::where('code', $code)->value('id');
        $add = fn (string $b, int $year, int $semester, string $kind, string $phase, string $study, string $date) => (new AcademicEvent)->forceFill([
            'batch_id' => $batch($b), 'year_level' => $year, 'semester' => $semester, 'study' => $study, 'intake' => 0, 'kind' => $kind, 'phase' => $phase,
            'sitting' => 0, 'title' => "{$b} Y{$year}S{$semester} {$kind} {$phase} {$study}", 'date' => $date])->save();
        foreach (['B22', 'B21'] as $b) {
            foreach ([[2, 2, '2026-03'], [3, 1, '2026-09'], [3, 2, '2027-03'], [4, 1, '2027-09']] as [$year, $semester, $month]) {
                foreach (['weekday' => '01', 'weekend' => '05'] as $study => $day) {
                    $add($b, $year, $semester, 'term', 'start', $study, "{$month}-{$day}");
                    $add($b, $year, $semester, 'result', '', $study, "{$month}-2".$day[1]);
                }
            }
        }
        $weekend = Shift::firstOrCreate(['code' => 'WKD'], ['name_en' => 'Weekend'])->id;
        $weekday = Shift::firstOrCreate(['code' => 'EVE'], ['name_en' => 'Evening'])->id;
        $titles = function (string $code, array $student) use ($weekday) {
            Student::factory()->create(['student_code' => $code, 'shift_id' => $weekday, ...$student]);
            $data = $this->postJson('/api/public/academic-calendar/lookup', ['student_code' => $code, 'password' => '123'])->assertOk()->json('data');
            $this->assertSame([$student['current_year_level'], $student['current_semester']], [$data['year_level'], $data['semester']]);

            return array_column($data['events'], 'title');
        };

        // Their semester, and only the first class day of the next one.
        $this->assertSame(['B22 Y3S1 term start weekday', 'B22 Y3S1 result  weekday', 'B22 Y3S2 term start weekday'],
            $titles('0012301', ['batch_id' => $batch('B22'), 'current_year_level' => 3, 'current_semester' => 1]));
        // Same batch, one semester behind: not the dates of their classmates.
        $this->assertSame(['B22 Y2S2 term start weekday', 'B22 Y2S2 result  weekday', 'B22 Y3S1 term start weekday'],
            $titles('0012302', ['batch_id' => $batch('B22'), 'current_year_level' => 2, 'current_semester' => 2]));
        // Another batch, on the weekend.
        $this->assertSame(['B21 Y3S2 term start weekend', 'B21 Y3S2 result  weekend', 'B21 Y4S1 term start weekend'],
            $titles('0012303', ['batch_id' => $batch('B21'), 'shift_id' => $weekend, 'current_year_level' => 3, 'current_semester' => 2]));
    }

    public function test_a_phone_stays_signed_in_to_the_calendar_until_the_password_changes(): void
    {
        Student::factory()->create(['student_code' => '0012345', 'batch_id' => Batch::where('code', 'B22')->value('id'), 'name_en' => 'SOK DARA']);
        $mine = fn (?string $key) => $this->getJson('/api/public/academic-calendar/mine', $key ? ['Authorization' => "Bearer {$key}"] : []);
        $key = $this->postJson('/api/public/academic-calendar/lookup', ['student_code' => '0012345', 'password' => '123'])->assertOk()->json('data.key');

        $data = $mine($key)->assertOk()->assertJsonPath('data.batch', 'B22')->json('data');
        $this->assertStringNotContainsString('SOK DARA', json_encode($data));
        $mine(null)->assertStatus(401)->assertJsonPath('reason', 'signed_out');
        $mine('made-up')->assertStatus(401);
        $mine(encrypt('something else'))->assertStatus(401);

        $new = $this->postJson('/api/public/academic-calendar/password', ['student_code' => '0012345', 'current_password' => '123', 'password' => 'my-own-1'])->assertOk()->json('key');
        $mine($key)->assertStatus(401);
        $mine($new)->assertOk()->assertJsonPath('data.default_password', false);

        $this->travel(181)->days();
        $mine($new)->assertStatus(401);
    }

    public function test_the_export_can_be_imported_again(): void
    {
        $this->upload(['fixes' => array_column($this->upload(['dry_run' => 1])->json('issues'), 'suggestion', 'row')])->assertOk();
        $file = $this->actingAs($this->admin)->get('/api/academic-calendar/export')->assertOk()->baseResponse->getFile();
        $again = new UploadedFile($file->getPathname(), 'calendar.xlsx', null, null, true);
        $report = $this->post('/api/academic-calendar/import', ['file' => $again], ['Accept' => 'application/json'])->assertOk()->json();
        $this->assertSame([count(self::ROWS), []], [$report['events'], $report['problems']]);
        $this->assertSame(count(self::ROWS), AcademicEvent::count());
    }

    public function test_holidays_are_listed_with_the_calendar_and_only_the_office_changes_them(): void
    {
        $holidays = collect($this->actingAs($this->admin)->getJson('/api/academic-calendar')->assertOk()->json('holidays'));
        $this->assertSame(21, $holidays->filter(fn (array $h) => str_starts_with($h['date'], '2026'))->count());
        $this->assertSame(22, $holidays->filter(fn (array $h) => str_starts_with($h['date'], '2027'))->count());

        $new = ['date' => '2028-01-01', 'name_en' => 'New Year', 'name_km' => 'ទិវាចូលឆ្នាំសកល'];
        $id = $this->postJson('/api/holidays', $new)->assertCreated()->json('data.id');
        $this->postJson('/api/holidays', $new)->assertUnprocessable()->assertJsonValidationErrors('date');
        $this->putJson("/api/holidays/{$id}", [...$new, 'name_en' => 'New Year Day'])->assertOk();
        $this->deleteJson("/api/holidays/{$id}")->assertOk();

        $this->actingAs(User::where('email', 'staff@example.com')->firstOrFail())->postJson('/api/holidays', $new)->assertForbidden();
    }

    public function test_students_see_only_the_dates_the_registrar_listed(): void
    {
        $rows = ['B22 Y3S1 WD Start,08/17/2026', 'B22 Y3S1 Result,12/19/2026', 'B22 Y3S1 Appeal Start,12/19/2026',
            'B22 Y3S1 S1 Announce Adm,12/21/2026', 'B22 Y3S1 S1 Admission Start,12/26/2026', 'B22 Y3S1 S1 Exam,01/16/2027',
            'B22 Y3S1 S1 Result,01/26/2027', 'B22 Y3S1 S1 Appeal Start,01/26/2027', 'B22 Y3S1 Egrade Submission,12/13/2026'];
        $file = UploadedFile::fake()->createWithContent('calendar.csv', implode("\n", ['Subject,Start Date', ...$rows]));
        $this->actingAs($this->admin)->post('/api/academic-calendar/import', ['file' => $file], ['Accept' => 'application/json'])->assertOk();

        $this->assertSame(
            ['B22 Y3S1 WD Start', 'B22 Y3S1 Result', 'B22 Y3S1 S1 Admission Start', 'B22 Y3S1 S1 Result'],
            AcademicEvent::query()->shownToStudents()->orderBy('date')->orderBy('id')->pluck('title')->all(),
        );
    }

    public function test_the_group_is_reminded_three_days_ahead_and_only_once(): void
    {
        $this->upload(['dry_run' => 1])->assertOk();
        AcademicEvent::create(['batch_id' => Batch::where('code', 'B22')->value('id'), 'kind' => 'other', 'title' => 'B22 Y3S1 Orientation <new>', 'date' => '2028-03-08']);
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true])]);

        $this->artisan('calendar:remind', ['--date' => '2028-03-05'])->expectsOutputToContain('Not sent')->assertSuccessful();
        Http::assertNothingSent();

        config(['services.telegram.bot_token' => 'test-token', 'services.telegram.calendar_chat_id' => '@test_group']);
        $this->artisan('calendar:remind', ['--date' => '2028-03-05'])->expectsOutputToContain('Reminder sent')->assertSuccessful();
        $this->artisan('calendar:remind', ['--date' => '2028-03-05'])->expectsOutputToContain('Already sent')->assertSuccessful();
        $this->artisan('calendar:remind', ['--date' => '2028-03-06'])->expectsOutputToContain('No calendar date')->assertSuccessful();
        Http::assertSentCount(1);
        Http::assertSent(fn ($request) => $request['chat_id'] === '@test_group' && str_contains($request['text'], 'Y3S1 Orientation &lt;new&gt;'));
    }
}
