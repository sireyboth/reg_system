<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSection;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\Lecturer;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\User;
use Illuminate\Database\QueryException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ExamSetupAndPeriodTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private function admin(): User
    {
        return User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function staff(): User
    {
        return User::where('email', 'staff@example.com')->firstOrFail();
    }

    private function campus(string $code = 'MAIN'): Campus
    {
        return Campus::firstOrCreate(['code' => $code], ['name_en' => "Campus {$code}", 'name_kh' => "Campus {$code}"]);
    }

    private function newPeriod(array $overrides = []): array
    {
        return $this->actingAs($this->admin())->postJson('/api/exam-periods', $overrides + [
            'campus_id' => $this->campus()->id,
            'title' => 'បញ្ជីរាយនាមសាស្ត្រាចារ្យកែវិញ្ញាសាប្រឡងសងលើកទី១',
            'term_title' => 'ឆ្នាំទី១ ឆមាសទី២ ជំនាន់២៣',
            'start_date' => '2026-10-03',
            'end_date' => '2026-10-05',
        ])->assertCreated()->json('data');
    }

    /** Places one student in a room so the period has a scheduled exam. */
    private function scheduleOne(array $period, int $seat = 5): ExamSection
    {
        $room = ExamRoom::create(['campus_id' => $this->campus()->id, 'code' => 'A101', 'capacity' => 40]);
        $subject = ExamSubject::create(['name_en' => 'Microeconomics']);
        $candidate = ExamCandidate::create(['exam_period_id' => $period['id'], 'student_code' => 'WU23-0001', 'full_name' => 'Test']);
        $registration = ExamRegistration::create(['exam_period_id' => $period['id'], 'exam_candidate_id' => $candidate->id,
            'exam_subject_id' => $subject->id, 'is_paid' => true]);
        $section = ExamSection::create(['exam_period_id' => $period['id'], 'exam_day_id' => $period['days'][0]['id'],
            'exam_time_slot_id' => $period['time_slots'][0]['id'], 'exam_room_id' => $room->id, 'exam_subject_id' => $subject->id]);
        ExamAssignment::create(['exam_period_id' => $period['id'], 'exam_registration_id' => $registration->id,
            'exam_section_id' => $section->id, 'exam_candidate_id' => $candidate->id, 'exam_day_id' => $section->exam_day_id,
            'exam_time_slot_id' => $section->exam_time_slot_id, 'exam_room_id' => $room->id, 'seat_no' => $seat]);

        return $section;
    }

    public function test_exam_menus_require_permission(): void
    {
        $this->getJson('/api/exam-periods')->assertUnauthorized();
        $this->actingAs($this->staff())->getJson('/api/exam-periods')->assertForbidden();
        $this->actingAs($this->staff())->getJson('/api/exam-setup/lecturers')->assertForbidden();
        $this->actingAs($this->admin())->getJson('/api/exam-periods')->assertOk();
    }

    public function test_lecturer_crud_and_unique_id(): void
    {
        $this->actingAs($this->admin());
        $id = $this->postJson('/api/exam-setup/lecturers', ['code' => 'L-0012', 'name_en' => 'Sok Dara', 'name_kh' => 'សុខ ដារា'])
            ->assertCreated()->json('data.id');
        $this->postJson('/api/exam-setup/lecturers', ['code' => 'L-0012', 'name_en' => 'Other'])
            ->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->putJson("/api/exam-setup/lecturers/{$id}", ['code' => 'L-0012', 'name_en' => 'Sok Dara', 'phone' => '012 345 678'])
            ->assertOk()->assertJsonPath('data.phone', '012 345 678');
        $this->getJson('/api/exam-setup/lecturers?search=dara')->assertOk()->assertJsonCount(1, 'data');
        $this->deleteJson("/api/exam-setup/lecturers/{$id}")->assertOk();
    }

    public function test_lecturer_import_creates_updates_and_reports_problems(): void
    {
        Lecturer::create(['code' => 'L-0001', 'name_en' => 'Old Name']);
        $csv = "ID,English Name,Khmer Name,Phone\nL-0001,Chan Sophea,ចាន់ សុភា,12345678\nL-0002,Keo Vanna,,\n,No Id,,\nL-0002,Duplicate,,\n";
        $path = tempnam(sys_get_temp_dir(), 'lec').'.csv';
        file_put_contents($path, $csv);
        $file = new UploadedFile($path, 'lecturers.csv', 'text/csv', null, true);

        $this->actingAs($this->admin());
        $preview = $this->post('/api/exam-setup/lecturers/import', ['file' => $file, 'dry_run' => '1'], ['Accept' => 'application/json'])
            ->assertOk()->json();
        $this->assertSame([1, 1, 2], [$preview['created'], $preview['updated'], $preview['skipped']]);
        $this->assertSame('Old Name', Lecturer::where('code', 'L-0001')->value('name_en'), 'Dry run must not save.');

        $file = new UploadedFile($path, 'lecturers.csv', 'text/csv', null, true);
        $this->post('/api/exam-setup/lecturers/import', ['file' => $file], ['Accept' => 'application/json'])->assertOk();
        $this->assertSame('Chan Sophea', Lecturer::where('code', 'L-0001')->value('name_en'));
        $this->assertSame('012345678', Lecturer::where('code', 'L-0001')->value('phone'));
        $this->assertSame(2, Lecturer::count());
    }

    public function test_export_xlsx_and_csv_and_lecturer_round_trip(): void
    {
        Lecturer::create(['code' => 'L-0012', 'name_en' => 'Sok Dara', 'name_kh' => 'សុខ ដារា', 'phone' => '012345678']);
        ExamRoom::create(['campus_id' => $this->campus()->id, 'code' => 'A101', 'building' => 'Building A', 'capacity' => 40]);
        $this->actingAs($this->admin());

        $setup = $this->get('/api/exam-setup-export?format=xlsx')->assertOk()
            ->assertHeader('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        $this->assertSame(['Khmer OS Siemreap'], $this->fontsInXlsx($setup->baseResponse->getFile()->getPathname()));
        $this->getJson('/api/exam-setup-export?format=csv')->assertUnprocessable()->assertJsonValidationErrors('list');

        $csv = $this->get('/api/exam-setup-export?format=csv&list=lecturers')->assertOk();
        $contents = file_get_contents($csv->baseResponse->getFile()->getPathname());
        $this->assertStringContainsString('សុខ ដារា', $contents);

        // The exported file imports back unchanged.
        $path = tempnam(sys_get_temp_dir(), 'lec').'.csv';
        file_put_contents($path, $contents);
        $report = $this->post('/api/exam-setup/lecturers/import', ['file' => new UploadedFile($path, 'l.csv', 'text/csv', null, true)],
            ['Accept' => 'application/json'])->assertOk()->json();
        $this->assertSame([0, 1, 0], [$report['created'], $report['updated'], $report['skipped']]);
        $this->assertSame('សុខ ដារា', Lecturer::where('code', 'L-0012')->value('name_kh'));

        $this->actingAs($this->staff())->get('/api/exam-setup-export?format=xlsx')->assertForbidden();
    }

    public function test_import_template_has_dropdowns_of_known_names_on_a_hidden_sheet(): void
    {
        ExamSubject::create(['name_en' => 'Business English II']);
        ExamSubject::create(['name_en' => 'Old Subject', 'is_active' => false]);
        Lecturer::create(['name_en' => 'Sok Dara']);
        Major::create(['name_en' => 'Computer Science', 'faculty_id' => Faculty::create(['name_en' => 'Science'])->id]);
        Batch::create(['code' => 'B24', 'name_en' => 'B24']);

        $this->actingAs($this->staff())->get('/api/exam-import-template')->assertForbidden();

        $response = $this->actingAs($this->admin())->get('/api/exam-import-template')->assertOk();
        $path = $response->getFile()->getPathname();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($path));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $workbook = $zip->getFromName('xl/workbook.xml');
        $strings = (string) $zip->getFromName('xl/sharedStrings.xml').(string) $zip->getFromName('xl/worksheets/sheet2.xml');
        $zip->close();

        // Major E, Subject F, Lecturer G, Batch H point at the Lists sheet; the Lists sheet is hidden.
        foreach (['E2:E3000' => 'A', 'F2:F3000' => 'B', 'G2:G3000' => 'C', 'H2:H3000' => 'D'] as $cells => $col) {
            $this->assertMatchesRegularExpression('/sqref="'.$cells.'"><formula1>Lists!\$'.$col.'\$2:\$'.$col.'\$\d+<\/formula1>/', $sheet);
        }
        // Before <legacyDrawing>: Excel refuses the file when the parts are out of order.
        $this->assertLessThan(strpos($sheet, '<legacyDrawing') ?: PHP_INT_MAX, strpos($sheet, '<dataValidations'));
        $this->assertMatchesRegularExpression('/<sheet state="hidden" name="Lists"/', $workbook);
        $this->assertStringContainsString('Business English II', $strings);
        $this->assertStringContainsString('Sok Dara', $strings);
        $this->assertStringNotContainsString('Old Subject', $strings);

        // The importer reads the first sheet only: the empty template is a valid file with nothing to import.
        $period = $this->newPeriod();
        $report = $this->post("/api/exam-periods/{$period['id']}/import",
            ['file' => new UploadedFile($path, 'exam-import-template.xlsx', null, null, true), 'dry_run' => 1],
            ['Accept' => 'application/json'])->assertOk()->json();
        $this->assertNull($report['fatal']);
        $this->assertSame(0, $report['total_rows']);
    }

    public function test_public_page_finds_a_student_by_name_without_revealing_the_id(): void
    {
        $period = $this->newPeriod();
        $this->scheduleOne($period);
        $add = fn (string $code, string $name) => ExamCandidate::create(['exam_period_id' => $period['id'], 'student_code' => $code, 'full_name' => $name, 'major' => 'Law', 'batch' => 'B24']);
        $add('0022909', 'Sok  Dara');
        $add('0022910', "សុខ\u{200B} ដារា");
        $url = '/api/public/exam-schedule';
        $code = ExamPeriod::find($period['id'])->public_code;

        // Not published yet: nothing to find.
        $this->postJson("{$url}/search-name", ['name' => 'Sok Dara', 'period' => $code])->assertUnprocessable()->assertJsonValidationErrors('name');
        ExamPeriod::whereKey($period['id'])->update(['status' => ExamPeriod::STATUS_LOCKED]);

        // Any word order, extra spaces ignored; the full ID never leaves the server.
        $found = $this->postJson("{$url}/search-name", ['name' => 'dara SOK', 'period' => $code])->assertOk();
        $found->assertJsonCount(1, 'data')->assertJsonPath('data.0.masked_code', '••••909')->assertJsonPath('data.0.full_name', 'Sok  Dara');
        $this->assertStringNotContainsString('0022909', $found->getContent());

        // Khmer typed without the space (and the stored name has a zero-width space).
        $this->postJson("{$url}/search-name", ['name' => 'សុខដារា', 'period' => $code])->assertOk()->assertJsonPath('data.0.masked_code', '••••910');

        // The picked key opens the timetable, still with the ID masked.
        $key = $found->json('data.0.key');
        $this->postJson("{$url}/lookup", ['key' => $key, 'period' => $code])->assertOk()
            ->assertJsonPath('data.student_code', '••••909')->assertJsonPath('data.full_name', 'Sok  Dara');
        // A typed ID still shows the ID in full.
        $this->postJson("{$url}/lookup", ['student_code' => '0022909', 'period' => $code])->assertOk()->assertJsonPath('data.student_code', '0022909');

        // A forged key, or a key used on another period's page, is refused.
        $this->postJson("{$url}/lookup", ['key' => 'forged', 'period' => $code])->assertUnprocessable()->assertJsonValidationErrors('name');
        $this->postJson("{$url}/lookup", ['key' => $key])->assertUnprocessable()->assertJsonValidationErrors('name');

        // Too short, or too many students with that name: no names are listed.
        $this->postJson("{$url}/search-name", ['name' => 'so', 'period' => $code])->assertUnprocessable()->assertJsonValidationErrors('name');
        foreach (range(1, 9) as $i) {
            $add("00300{$i}", "Chan Student{$i}");
        }
        $this->postJson("{$url}/search-name", ['name' => 'Chan', 'period' => $code])->assertUnprocessable()->assertJsonMissingPath('data');
        $this->postJson("{$url}/search-name", ['name' => 'Chan Student3', 'period' => $code])->assertOk()->assertJsonCount(1, 'data');
        $this->postJson("{$url}/search-name", ['name' => 'Nobody Here', 'period' => $code])->assertUnprocessable();
    }

    public function test_room_capacity_cannot_drop_below_a_seat_in_use(): void
    {
        $period = $this->newPeriod();
        $section = $this->scheduleOne($period, seat: 30);

        $this->actingAs($this->admin())
            ->putJson("/api/exam-setup/rooms/{$section->exam_room_id}", ['campus_id' => $section->room->campus_id, 'code' => 'A101', 'capacity' => 25])
            ->assertUnprocessable()->assertJsonValidationErrors('capacity');
        $this->putJson("/api/exam-setup/rooms/{$section->exam_room_id}", ['campus_id' => $section->room->campus_id, 'code' => 'A101', 'capacity' => 30])->assertOk();
        $this->deleteJson("/api/exam-setup/rooms/{$section->exam_room_id}")->assertUnprocessable();
    }

    public function test_new_period_gets_default_time_slots_and_one_day_per_date(): void
    {
        $period = $this->newPeriod();

        $this->assertSame('draft', $period['status']);
        $this->assertSame(
            [['08:00', '09:30'], ['09:50', '11:20'], ['13:00', '14:30'], ['14:50', '16:20']],
            array_map(fn ($s) => [$s['start_time'], $s['end_time']], $period['time_slots']),
        );
        $this->assertSame(['2026-10-03', '2026-10-04', '2026-10-05'], array_column($period['days'], 'date'));
    }

    public function test_time_slots_may_not_overlap_and_can_be_edited(): void
    {
        $period = $this->newPeriod();
        $this->actingAs($this->admin());

        $this->putJson("/api/exam-periods/{$period['id']}/time-slots", ['slots' => [
            ['start_time' => '08:00', 'end_time' => '10:00'],
            ['start_time' => '09:30', 'end_time' => '11:00'],
        ]])->assertUnprocessable()->assertJsonValidationErrors('slots.1.start_time');

        $this->putJson("/api/exam-periods/{$period['id']}/time-slots", ['slots' => [
            ['start_time' => '10:00', 'end_time' => '09:00'],
        ]])->assertUnprocessable()->assertJsonValidationErrors('slots.0.end_time');

        $slots = $period['time_slots'];
        $saved = $this->putJson("/api/exam-periods/{$period['id']}/time-slots", ['slots' => [
            ['id' => $slots[0]['id'], 'start_time' => '07:30', 'end_time' => '09:00'],
            ['id' => $slots[1]['id'], 'start_time' => '09:30', 'end_time' => '11:00'],
        ]])->assertOk()->json('data.time_slots');
        $this->assertSame([$slots[0]['id'], $slots[1]['id']], array_column($saved, 'id'));
        $this->assertSame(['07:30', '09:30'], array_column($saved, 'start_time'));
    }

    public function test_slot_or_day_with_exams_cannot_be_removed(): void
    {
        $period = $this->newPeriod();
        $this->scheduleOne($period);
        $this->actingAs($this->admin());

        $this->putJson("/api/exam-periods/{$period['id']}/time-slots", ['slots' => [
            ['id' => $period['time_slots'][1]['id'], 'start_time' => '09:50', 'end_time' => '11:20'],
        ]])->assertUnprocessable()->assertJsonValidationErrors('slots');

        $this->putJson("/api/exam-periods/{$period['id']}/days", ['dates' => ['2026-10-04']])
            ->assertUnprocessable()->assertJsonValidationErrors('dates');
        $this->putJson("/api/exam-periods/{$period['id']}/days", ['dates' => ['2026-10-03']])
            ->assertOk()->assertJsonCount(1, 'data.days');

        $this->putJson("/api/exam-periods/{$period['id']}", [
            'campus_id' => $period['campus_id'], 'title' => 'T', 'start_date' => '2026-10-04', 'end_date' => '2026-10-06',
        ])->assertUnprocessable()->assertJsonValidationErrors('start_date');
    }

    public function test_locked_period_rejects_timetable_changes_and_delete(): void
    {
        $period = $this->newPeriod();
        ExamPeriod::whereKey($period['id'])->update(['status' => 'locked']);
        $this->actingAs($this->admin());

        $this->putJson("/api/exam-periods/{$period['id']}/days", ['dates' => ['2026-10-03']])->assertUnprocessable();
        $this->deleteJson("/api/exam-periods/{$period['id']}")->assertUnprocessable();
    }

    public function test_database_blocks_double_booking_a_student_or_a_seat(): void
    {
        $period = $this->newPeriod();
        $section = $this->scheduleOne($period, seat: 5);
        $other = ExamSubject::create(['name_en' => 'Khmer Studies']);
        $candidate = ExamCandidate::first();
        $registration = ExamRegistration::create(['exam_period_id' => $period['id'], 'exam_candidate_id' => $candidate->id,
            'exam_subject_id' => $other->id, 'is_paid' => true]);
        $base = ['exam_period_id' => $period['id'], 'exam_registration_id' => $registration->id, 'exam_section_id' => $section->id,
            'exam_day_id' => $section->exam_day_id, 'exam_time_slot_id' => $section->exam_time_slot_id, 'exam_room_id' => $section->exam_room_id];

        // Same student, same day and time slot, different seat.
        try {
            ExamAssignment::create($base + ['exam_candidate_id' => $candidate->id, 'seat_no' => 6]);
            $this->fail('A student was booked twice in one time slot.');
        } catch (QueryException) {
        }

        // Different student, same seat.
        $second = ExamCandidate::create(['exam_period_id' => $period['id'], 'student_code' => 'WU23-0002', 'full_name' => 'Two']);
        try {
            ExamAssignment::create($base + ['exam_candidate_id' => $second->id, 'seat_no' => 5]);
            $this->fail('One seat was given to two students.');
        } catch (QueryException) {
        }

        $this->assertSame(1, ExamAssignment::count());
    }

    public function test_delete_draft_period_removes_its_schedule(): void
    {
        $period = $this->newPeriod();
        $this->scheduleOne($period);

        $this->actingAs($this->admin())->deleteJson("/api/exam-periods/{$period['id']}")->assertOk();
        $this->assertSame(0, ExamAssignment::count());
        $this->assertSame(0, ExamPeriod::count());
    }

    public function test_period_needs_a_campus(): void
    {
        $this->actingAs($this->admin())->postJson('/api/exam-periods', [
            'title' => 'T', 'start_date' => '2026-10-03', 'end_date' => '2026-10-03',
        ])->assertUnprocessable()->assertJsonValidationErrors('campus_id');
    }

    public function test_campus_user_only_sees_and_edits_their_own_campus(): void
    {
        $a = $this->campus('A');
        $b = $this->campus('B');
        $periodA = $this->newPeriod(['campus_id' => $a->id, 'title' => 'Period A']);
        $periodB = $this->newPeriod(['campus_id' => $b->id, 'title' => 'Period B']);

        $limited = User::factory()->create(['is_active' => true]);
        $limited->roles()->sync($this->admin()->roles->pluck('id')->all());
        $limited->campuses()->sync([$a->id]);
        $this->actingAs($limited);

        // The list shows only campus A, and the other campus's URLs do not exist for this user.
        $this->getJson('/api/exam-periods')->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $periodA['id']);
        $this->getJson("/api/exam-periods/{$periodA['id']}")->assertOk();
        $this->getJson("/api/exam-periods/{$periodB['id']}")->assertNotFound();
        $this->getJson("/api/exam-periods/{$periodB['id']}/sections")->assertNotFound();
        $this->putJson("/api/exam-periods/{$periodB['id']}", ['campus_id' => $a->id, 'title' => 'x', 'start_date' => '2026-10-03', 'end_date' => '2026-10-05'])->assertNotFound();
        $this->deleteJson("/api/exam-periods/{$periodB['id']}")->assertNotFound();

        // They cannot create or move a period into a campus they do not have.
        $this->postJson('/api/exam-periods', ['campus_id' => $b->id, 'title' => 'T', 'start_date' => '2026-10-03', 'end_date' => '2026-10-03'])
            ->assertUnprocessable()->assertJsonValidationErrors('campus_id');
        $this->postJson('/api/exam-periods', ['campus_id' => $a->id, 'title' => 'T', 'start_date' => '2026-10-03', 'end_date' => '2026-10-03'])->assertCreated();

        // A user with no campus ticked still sees everything.
        $this->actingAs($this->admin())->getJson('/api/exam-periods')->assertJsonCount(3, 'data');
    }

    public function test_campus_user_only_gets_their_campuses_as_choices(): void
    {
        $a = $this->campus('A');
        $this->campus('B');
        $limited = User::factory()->create(['is_active' => true]);
        $limited->roles()->sync($this->admin()->roles->pluck('id')->all());
        $limited->campuses()->sync([$a->id]);

        $this->actingAs($limited)->getJson('/api/lookups')->assertOk()->assertJsonCount(1, 'campuses')->assertJsonPath('campuses.0.id', $a->id);
    }
}
