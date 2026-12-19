<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamDay;
use App\Models\Exam\ExamNameAlias;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\ExamTimeSlot;
use App\Models\Exam\Lecturer;
use App\Models\User;
use App\Services\Exports\ExcelFormat;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Tests\TestCase;

class ExamWorkflowTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private array $period;

    protected function setUp(): void
    {
        parent::setUp();
        $this->actingAs(User::where('email', 'admin@example.com')->firstOrFail());
        $this->period = $this->postJson('/api/exam-periods', [
            'campus_id' => Campus::firstOrCreate(['code' => 'MAIN'], ['name_en' => 'Main', 'name_kh' => 'Main'])->id,
            'title' => 'បញ្ជីរាយនាមសាស្ត្រាចារ្យកែវិញ្ញាសាប្រឡងសងលើកទី១',
            'term_title' => 'ឆ្នាំទី១ ឆមាសទី២ ជំនាន់២៣',
            'start_date' => '2026-10-03',
            'end_date' => '2026-10-04',
        ])->assertCreated()->json('data');
    }

    private function url(string $path = ''): string
    {
        return "/api/exam-periods/{$this->period['id']}{$path}";
    }

    private function csv(string $contents): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'exam').'.csv';
        file_put_contents($path, $contents);

        return new UploadedFile($path, 'retake.csv', 'text/csv', null, true);
    }

    private function import(string $csv, array $mappings = [], bool $dryRun = false): array
    {
        return $this->post($this->url('/import'), [
            'file' => $this->csv($csv),
            'dry_run' => $dryRun ? '1' : '0',
            'mappings' => json_encode($mappings),
        ], ['Accept' => 'application/json'])->assertOk()->json();
    }

    private const FILE = "N.O,Full Name,Student ID,Phone Number,Major,Subject,Lecturer,Batch\n"
        ."1,Sok Pisith,WU23-0145,12345678,Accounting,Principles of Accounting,Chan Sophea,23\n"
        ."2,Sok Pisith,WU23-0145,12345678,Accounting,Business English II,Keo Vanna,23\n"
        ."3,Chan Sreynich,WU23-0188,096221870,Management,Microeconomics,Dr. Sok Dara,23\n"
        ."4,Ly Vichet,WU23-0203,088902114,IT,Principles of Accounting,Chan Sophea,23\n"
        ."5,Ly Vichet,WU23-0203,088902114,IT,Business English II,Keo Vanna,23\n"
        ."6,,,,,Khmer Studies,Meas Sovann,23\n"
        ."7,Ly Vichet,WU23-0203,088902114,IT,Business English II,Keo Vanna,23\n";

    /** Imports the standard file with every subject paid. */
    private function importPaid(): void
    {
        $this->import(self::FILE);
        ExamRegistration::query()->update(['is_paid' => true]);
    }

    private function day(int $i = 0): int
    {
        return $this->period['days'][$i]['id'];
    }

    private function slot(int $i = 0): int
    {
        return $this->period['time_slots'][$i]['id'];
    }

    private function place(string $subject, int $slot, array $roomIds = [], int $day = 0): array
    {
        $s = ExamSubject::where('name_en', $subject)->firstOrFail();
        $lecturer = ExamRegistration::where('exam_subject_id', $s->id)->value('lecturer_id');

        return $this->postJson($this->url('/place'), [
            'subject_id' => $s->id, 'lecturer_id' => $lecturer, 'day_id' => $this->day($day),
            'time_slot_id' => $this->slot($slot), 'room_ids' => $roomIds,
        ])->assertOk()->json();
    }

    // ---- Import -------------------------------------------------------------------------------------

    public function test_import_preview_saves_nothing_and_reports_rows(): void
    {
        Lecturer::create(['code' => 'L-0012', 'name_en' => 'Sok Dara']);
        $report = $this->import(self::FILE, dryRun: true);

        $this->assertSame(7, $report['total_rows']);
        $this->assertSame(5, $report['ready']);
        $this->assertSame(2, $report['errors']); // empty student ID, duplicate row 7
        $this->assertSame(3, $report['students']);
        $this->assertSame(0, ExamCandidate::count());

        $sokDara = collect($report['unknown'])->firstWhere('text', 'Dr. Sok Dara');
        $this->assertSame('Sok Dara', $sokDara['suggestion']['name']);
        $this->assertSame(Lecturer::where('code', 'L-0012')->value('id'), $sokDara['choice']);
    }

    public function test_import_links_chosen_names_and_remembers_them(): void
    {
        $dara = Lecturer::create(['code' => 'L-0012', 'name_en' => 'Sok Dara']);
        $report = $this->import(self::FILE, ['lecturer|dr. sok dara' => $dara->id]);

        $this->assertSame(5, $report['ready']);
        $this->assertSame(3, ExamCandidate::count());
        $this->assertSame('012345678', ExamCandidate::where('student_code', 'WU23-0145')->value('phone'));
        $this->assertSame($dara->id, ExamRegistration::whereHas('subject', fn ($q) => $q->where('name_en', 'Microeconomics'))->value('lecturer_id'));
        $this->assertTrue(ExamNameAlias::where('alias', 'dr. sok dara')->exists());
        $this->assertSame(0, ExamRegistration::where('is_paid', true)->count(), 'Imported subjects start unpaid.');

        // Importing the same file again adds nothing.
        $again = $this->import(self::FILE);
        $this->assertSame(0, $again['ready']);
        $this->assertSame(5, $again['already_imported']);
        $this->assertSame([], $again['unknown'], 'Remembered spellings are not asked again.');
    }

    public function test_two_new_spellings_in_one_file_become_one_subject(): void
    {
        $csv = "Student ID,Full Name,Subject,Lecturer\n"
            ."A1,One,Business English II,Keo Vanna\n"
            ."A2,Two,Business English II,Keo Vanna\n"
            ."A3,Three,Bus. English II,Keo Vanna\n";

        $preview = $this->import($csv, dryRun: true);
        $short = collect($preview['unknown'])->firstWhere('text', 'Bus. English II');
        $this->assertSame('as:subject|business english ii', $short['choice']);
        $this->assertSame('Business English II', $short['same_as']);

        $this->import($csv, collect($preview['unknown'])->pluck('choice', 'key')->all());
        $this->assertSame(1, ExamSubject::count());
        $this->assertSame(3, ExamRegistration::count());
        $this->assertTrue(ExamNameAlias::where('alias', 'bus. english ii')->exists());
    }

    public function test_lecturers_with_alike_names_are_never_suggested_as_the_same_person(): void
    {
        Lecturer::create(['code' => 'L-1', 'name_en' => 'CHAN SOCHEAT']);
        Lecturer::create(['code' => 'L-2', 'name_en' => 'SOU DARA']);
        Lecturer::create(['code' => 'L-3', 'name_en' => 'Sok Dara']);
        $csv = "Student ID,Full Name,Subject,Lecturer\nA1,One,Accounting,Chan Sophea\nA2,Two,Accounting,Dr. Sok Dara\n";

        $unknown = collect($this->import($csv, dryRun: true)['unknown'])->keyBy('text');
        $this->assertNull($unknown['Chan Sophea']['suggestion']);
        $this->assertSame('new', $unknown['Chan Sophea']['choice']);
        $this->assertSame('Sok Dara', $unknown['Dr. Sok Dara']['suggestion']['name'], 'Title ignored, exact name wins over SOU DARA.');
    }

    public function test_import_rejects_a_file_without_the_needed_columns(): void
    {
        $this->post($this->url('/import'), ['file' => $this->csv("Name,Phone\nA,1\n")], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('fatal', fn ($v) => str_contains($v, 'Student ID'));
    }

    // ---- Payment ------------------------------------------------------------------------------------

    public function test_payment_filters_and_audit(): void
    {
        $this->import(self::FILE);
        $reg = ExamRegistration::whereHas('candidate', fn ($q) => $q->where('student_code', 'WU23-0145'))->first();

        $this->putJson($this->url("/registrations/{$reg->id}/payment"), ['is_paid' => true])
            ->assertOk()->assertJsonPath('data.paid', 1)->assertJsonPath('data.total', 2);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'ExamRegistration', 'record_id' => $reg->id]);

        $this->getJson($this->url('/candidates?payment=partial'))->assertOk()->assertJsonCount(1, 'data');
        $this->getJson($this->url('/candidates?payment=none'))->assertOk()->assertJsonCount(2, 'data');

        $this->postJson($this->url("/candidates/{$reg->exam_candidate_id}/pay-all"))->assertOk()->assertJsonPath('data.paid', 2);
        $this->getJson($this->url('/candidates?payment=paid'))->assertOk()->assertJsonCount(1, 'data');
    }

    private function sheetXml(\Illuminate\Testing\TestResponse $response): string
    {
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $zip->close();

        return $sheet;
    }

    public function test_payment_list_exports_one_row_per_subject_with_the_screen_filters(): void
    {
        $this->import(self::FILE);
        $reg = ExamRegistration::whereHas('candidate', fn ($q) => $q->where('student_code', 'WU23-0145'))->first();
        $this->putJson($this->url("/registrations/{$reg->id}/payment"), ['is_paid' => true])->assertOk();

        $all = $this->sheetXml($this->get($this->url('/export/students'))->assertOk());
        foreach (['WU23-0145', 'WU23-0188', 'WU23-0203', 'Principles of Accounting', 'Paid', 'Not paid', 'In schedule', 'Subjects paid', 'Total subjects'] as $text) {
            $this->assertStringContainsString($text, $all);
        }
        // Header block like the roster: country heading, student-list title with the round from the period title.
        foreach (['ព្រះរាជាណាចក្រកម្ពុជា', 'បញ្ជីរាយនាមនិស្សិតប្រឡងសងលើកទី១', 'ឆ្នាំទី១ ឆមាសទី២ ជំនាន់២៣', '<mergeCell ref="A5:M5"', 'orientation="landscape"'] as $text) {
            $this->assertStringContainsString($text, $all);
        }
        // Table header on row 9; WU23-0145 paid 1 of 2 subjects: both of their rows carry 1 and 2 in columns G and H.
        $this->assertMatchesRegularExpression('/<c r="G10"[^>]*><v>1<\/v><\/c><c r="H10"[^>]*><v>2<\/v>/', $all);
        $this->assertMatchesRegularExpression('/<c r="G11"[^>]*><v>1<\/v><\/c><c r="H11"[^>]*><v>2<\/v>/', $all);
        // 5 subjects (the duplicate line and the line without a student are not registrations) on rows 10-14.
        $this->assertStringContainsString('<c r="A14"', $all);
        $this->assertStringNotContainsString('<c r="A15"', $all);

        // Signature blocks: defaults until saved, then the saved ones; a blank block is left out.
        $this->assertStringContainsString('ការិយាល័យហិរញ្ញវត្ថុ', $all);
        $signers = $this->getJson($this->url())->assertOk()->json('data.payment_signers');
        $this->assertCount(4, $signers);
        $signers[1] = ['heading' => '', 'position' => '', 'name' => ''];
        $signers[3]['name'] = 'សុខ ចាន់';
        $this->putJson($this->url('/payment-signers'), ['signers' => $signers])->assertOk()->assertJsonPath('data.3.name', 'សុខ ចាន់');
        $signed = $this->sheetXml($this->get($this->url('/export/students'))->assertOk());
        $this->assertStringContainsString('សុខ ចាន់', $signed);
        $this->assertStringNotContainsString('ការិយាល័យហិរញ្ញវត្ថុ', $signed);
        $this->putJson($this->url('/payment-signers'), ['signers' => array_slice($signers, 0, 3)])->assertUnprocessable();

        $partial = $this->sheetXml($this->get($this->url('/export/students?payment=partial'))->assertOk());
        $this->assertStringContainsString('WU23-0145', $partial);
        $this->assertStringNotContainsString('WU23-0188', $partial);

        $this->getJson($this->url('/export/students?payment=bogus'))->assertUnprocessable();
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->get($this->url('/export/students'))->assertForbidden();
    }

    public function test_attendance_results_export_shows_marks_only_for_saved_rooms(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);

        $before = $this->sheetXml($this->get($this->url('/export/attendance-results'))->assertOk());
        $this->assertStringContainsString('Not recorded', $before);
        $this->assertStringNotContainsString('>Present<', $before);

        $sectionId = $this->getJson($this->url('/sections'))->json('data.0.id');
        $students = $this->getJson($this->url("/sections/{$sectionId}/attendance"))->json('data.students');
        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [
            $students[0]['assignment_id'] => 'reject',
            $students[1]['assignment_id'] => 'present',
        ]])->assertOk();

        $after = $this->sheetXml($this->get($this->url('/export/attendance-results?day_id='.$this->day()))->assertOk());
        $this->assertStringContainsString('Reject', $after);
        $this->assertStringContainsString('Present', $after);
        $this->assertStringNotContainsString('Not recorded', $after);
        $this->assertStringContainsString('A101', $after);
    }

    public function test_a_student_or_subject_can_be_added_by_hand(): void
    {
        $this->import(self::FILE);
        $accounting = ExamSubject::where('name_en', 'Principles of Accounting')->value('id');
        $micro = ExamSubject::where('name_en', 'Microeconomics')->value('id');
        $lecturer = Lecturer::where('name_en', 'Dr. Sok Dara')->value('id');

        // A new student needs a name; the subject starts as not paid and is logged.
        $this->postJson($this->url('/registrations'), ['student_code' => '0022909', 'subject_id' => $micro])
            ->assertUnprocessable()->assertJsonValidationErrors('full_name');
        $this->postJson($this->url('/registrations'), [
            'student_code' => ' 0022909 ', 'full_name' => 'Keo Dara', 'major' => 'IT', 'batch' => '23',
            'subject_id' => $micro, 'lecturer_id' => $lecturer,
        ])->assertCreated()->assertJsonPath('data.student_code', '0022909')->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.paid', 0)->assertJsonPath('data.subjects.0.lecturer', 'Dr. Sok Dara');
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'ExamRegistration', 'event' => 'created']);

        // A Student ID already in the exam gets the subject added; the typed name does not overwrite theirs.
        $this->postJson($this->url('/registrations'), ['student_code' => 'WU23-0188', 'full_name' => 'Other Name', 'subject_id' => $accounting])
            ->assertCreated()->assertJsonPath('data.full_name', 'Chan Sreynich')->assertJsonPath('data.total', 2);

        // The same subject twice is refused; so is an unknown subject.
        $this->postJson($this->url('/registrations'), ['student_code' => 'WU23-0188', 'subject_id' => $accounting])
            ->assertUnprocessable()->assertJsonValidationErrors('subject_id');
        $this->postJson($this->url('/registrations'), ['student_code' => 'WU23-0188', 'subject_id' => 99999])
            ->assertUnprocessable()->assertJsonValidationErrors('subject_id');
        $this->assertSame(4, ExamCandidate::count());

        // Staff without exam-periods.update cannot add.
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->postJson($this->url('/registrations'), ['student_code' => 'X1', 'full_name' => 'X', 'subject_id' => $micro])
            ->assertForbidden();
    }

    public function test_a_students_details_can_be_corrected(): void
    {
        $this->import(self::FILE);
        $student = ExamCandidate::where('student_code', 'WU23-0188')->firstOrFail();

        // A padded Student ID is kept exactly as typed; blank optional fields become empty; the change is logged.
        $this->putJson($this->url("/candidates/{$student->id}"), [
            'student_code' => ' 0022909 ', 'full_name' => 'Chan Sreynit', 'phone' => '', 'major' => 'Management', 'batch' => '24',
        ])->assertOk()->assertJsonPath('data.student_code', '0022909')->assertJsonPath('data.full_name', 'Chan Sreynit')
            ->assertJsonPath('data.phone', null)->assertJsonPath('data.batch', '24')->assertJsonPath('data.total', 1);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'ExamCandidate', 'record_id' => $student->id, 'event' => 'updated']);

        // Another student's Student ID and a blank name are refused.
        $this->putJson($this->url("/candidates/{$student->id}"), ['student_code' => 'WU23-0145', 'full_name' => 'X'])
            ->assertUnprocessable()->assertJsonValidationErrors('student_code');
        $this->putJson($this->url("/candidates/{$student->id}"), ['student_code' => '0022909', 'full_name' => ' '])
            ->assertUnprocessable()->assertJsonValidationErrors('full_name');

        // The same Student ID in another exam period is a different record and cannot be reached through this one.
        $other = ExamCandidate::create(['exam_period_id' => ExamPeriod::create([
            'campus_id' => $this->period['campus_id'], 'title' => 'Other', 'start_date' => '2026-11-01', 'end_date' => '2026-11-02',
        ])->id, 'student_code' => 'WU23-0188', 'full_name' => 'Other period']);
        $this->putJson($this->url("/candidates/{$other->id}"), ['student_code' => 'Z', 'full_name' => 'Z'])->assertNotFound();

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->putJson($this->url("/candidates/{$student->id}"), ['student_code' => 'Z', 'full_name' => 'Z'])->assertForbidden();
    }

    public function test_a_student_is_deleted_with_their_subjects_unless_one_has_a_seat(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);

        // Sok Pisith has a seat for Accounting: refused, nothing removed.
        $seated = ExamCandidate::where('student_code', 'WU23-0145')->firstOrFail();
        $this->deleteJson($this->url("/candidates/{$seated->id}"))->assertUnprocessable();
        $this->assertSame(2, $seated->registrations()->count());

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $free = ExamCandidate::where('student_code', 'WU23-0188')->firstOrFail();
        $this->actingAs($staff)->deleteJson($this->url("/candidates/{$free->id}"))->assertForbidden();

        $this->actingAs(User::where('email', 'admin@example.com')->firstOrFail())
            ->deleteJson($this->url("/candidates/{$free->id}"))->assertOk();
        $this->assertDatabaseMissing('exam_candidates', ['id' => $free->id]);
        $this->assertSame(0, ExamRegistration::where('exam_candidate_id', $free->id)->count());
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'ExamCandidate', 'record_id' => $free->id, 'event' => 'deleted']);
    }

    public function test_only_paid_subjects_are_placed_and_a_placed_subject_cannot_be_unpaid(): void
    {
        $this->import(self::FILE);
        $accounting = ExamSubject::where('name_en', 'Principles of Accounting')->first();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);

        $result = $this->place('Principles of Accounting', 0, [$room->id]);
        $this->assertSame(0, $result['placed'], 'Unpaid subjects are not placed.');

        $reg = ExamRegistration::where('exam_subject_id', $accounting->id)->first();
        $this->putJson($this->url("/registrations/{$reg->id}/payment"), ['is_paid' => true])->assertOk();
        $this->assertSame(1, $this->place('Principles of Accounting', 0, [$room->id])['placed']);

        $this->putJson($this->url("/registrations/{$reg->id}/payment"), ['is_paid' => false])->assertUnprocessable();
        $this->deleteJson($this->url("/registrations/{$reg->id}"))->assertUnprocessable();
    }

    // ---- Scheduling ---------------------------------------------------------------------------------

    public function test_seats_are_numbered_and_rooms_never_overfill(): void
    {
        $this->importPaid();
        $small = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'S1', 'capacity' => 1]);
        $big = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'B1', 'capacity' => 30]);

        // Two students for Accounting, one seat in S1: the second goes to B1.
        $result = $this->place('Principles of Accounting', 0, [$small->id, $big->id]);
        $this->assertSame(2, $result['placed']);
        $this->assertSame(1, ExamAssignment::where('exam_room_id', $small->id)->count());
        $this->assertSame([1], ExamAssignment::where('exam_room_id', $big->id)->pluck('seat_no')->all());

        // Only S1 offered and it is full: nobody placed, with a reason.
        $result = $this->place('Microeconomics', 0, [$small->id]);
        $this->assertSame(0, $result['placed']);
        $this->assertStringContainsString('No free seat', $result['skipped'][0]['reason']);
    }

    public function test_a_student_cannot_sit_two_exams_at_the_same_time(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $other = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'B201', 'capacity' => 40]);

        $this->assertSame(2, $this->place('Principles of Accounting', 0, [$room->id])['placed']);

        // Business English at the same day + time, even in another room: both students already sit Accounting.
        $result = $this->place('Business English II', 0, [$other->id]);
        $this->assertSame(0, $result['placed']);
        $this->assertCount(2, $result['skipped']);
        $this->assertStringContainsString('Already sits Principles of Accounting', $result['skipped'][0]['reason']);

        // Next slot is fine.
        $this->assertSame(2, $this->place('Business English II', 1, [$other->id])['placed']);
    }

    public function test_rooms_of_another_campus_are_never_offered_or_filled(): void
    {
        $this->importPaid();
        $mine = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $otherCampus = Campus::firstOrCreate(['code' => 'OTHER'], ['name_en' => 'Other', 'name_kh' => 'Other']);
        // Same room number at the other campus is allowed.
        $theirs = ExamRoom::create(['campus_id' => $otherCampus->id, 'code' => 'A101', 'capacity' => 40]);

        // The board lists only this campus's rooms.
        $rooms = $this->getJson($this->url('/board'))->assertOk()->json('data.rooms');
        $this->assertSame([$mine->id], array_column($rooms, 'id'));

        // Asking for the other campus's room places nobody; auto-schedule only uses this campus's rooms.
        $this->assertSame(0, $this->place('Principles of Accounting', 0, [$theirs->id])['placed']);
        $this->postJson($this->url('/auto-schedule'))->assertOk();
        $this->assertSame(0, ExamAssignment::where('exam_room_id', $theirs->id)->count());
        $this->assertGreaterThan(0, ExamAssignment::where('exam_room_id', $mine->id)->count());
    }

    public function test_a_room_saved_without_a_campus_keeps_its_campus(): void
    {
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => '104', 'capacity' => 20]);

        $this->putJson("/api/exam-setup/rooms/{$room->id}", ['code' => '104', 'building' => 'TK', 'capacity' => 25])
            ->assertOk()->assertJsonPath('data.campus_id', $this->period['campus_id'])->assertJsonPath('data.capacity', 25);

        // A new room with no campus, from a user who sees every campus, still has to name one.
        $this->postJson('/api/exam-setup/rooms', ['code' => '200', 'capacity' => 20])
            ->assertUnprocessable()->assertJsonValidationErrors('campus_id');
    }

    public function test_auto_schedule_places_everyone_without_clashes_and_can_be_locked(): void
    {
        $this->importPaid();
        ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 2]);
        ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'B201', 'capacity' => 2]);

        $result = $this->postJson($this->url('/auto-schedule'))->assertOk()->json();

        $this->assertSame(0, $result['left']);
        $this->assertSame(ExamRegistration::where('is_paid', true)->count(), $result['placed']);
        $this->assertSame($result['placed'], ExamAssignment::count());
        // Never two exams for one student at the same time.
        $clashes = ExamAssignment::selectRaw('exam_candidate_id, exam_day_id, exam_time_slot_id, count(*) n')
            ->groupBy('exam_candidate_id', 'exam_day_id', 'exam_time_slot_id')->having('n', '>', 1)->count();
        $this->assertSame(0, $clashes);
        // Running it again has nothing left to do, and the result can be locked.
        $this->assertSame(0, $this->postJson($this->url('/auto-schedule'))->assertOk()->json('placed'));
        $this->postJson($this->url('/lock'))->assertOk();
    }

    public function test_attendance_excel_has_the_form_layout_and_the_logo(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => '104', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);

        $response = $this->get($this->url('/export/attendance'))->assertOk();
        $file = $response->baseResponse->getFile()->getPathname();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($file));
        $this->assertNotFalse($zip->getFromName('xl/media/logo_wu.png'));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $this->assertStringContainsString('<drawing r:id="rIdLogo"/>', $sheet);
        $this->assertStringContainsString('<mergeCell ref="A5:I5"', $sheet);
        $this->assertStringContainsString('Principles of Accounting', $sheet);
        $this->assertStringContainsString('ម៉ោងប្រឡង', $sheet);
        $zip->close();
        copy($file, sys_get_temp_dir().'/attendance-sample.xlsx');
    }

    public function test_room_excel_matches_the_printed_door_list(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => '104', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);

        $response = $this->get($this->url('/export/room?room_id='.$room->id))->assertOk();
        $file = $response->baseResponse->getFile()->getPathname();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($file));
        $this->assertNotFalse($zip->getFromName('xl/media/logo_wu.png'));
        $this->assertNotFalse($zip->getFromName('xl/media/stamp-exam.png'));
        $this->assertStringContainsString('stamp-exam.png', $zip->getFromName('xl/drawings/_rels/drawing1.xml.rels'));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $this->assertStringContainsString('<mergeCell ref="A5:H5"', $sheet);
        $this->assertMatchesRegularExpression('/<pageMargins[^>]*left="0.25"/', $sheet);
        foreach (['នាម-គោត្តនាម', 'ផ្សេងៗ', 'ហត្ថលេខាអនុរក្ស', 'កិច្ចការប្រឡង', 'Principles of Accounting'] as $text) {
            $this->assertStringContainsString($text, $sheet);
        }
        $zip->close();
        copy($file, sys_get_temp_dir().'/room-sample.xlsx');
    }

    public function test_score_list_excel_matches_the_printed_score_list(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => '104', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);
        $this->putJson($this->url('/score-due'), ['score_due_text' => '៣០ កញ្ញា ២០២៦'])->assertOk();
        $signers = [
            ['heading' => 'ហត្ថលេខាសាស្ត្រាចារ្យ', 'position' => '', 'name' => ''],
            ['heading' => 'បានឃើញ និងឯកភាព', 'position' => 'ដោយព្រឹទ្ធបុរស-រង', 'name' => ' លោក សុខ ចាន់ '],
            ['heading' => 'ពិនិត្យដោយ', 'position' => 'ការិយាល័យកម្មវិធីសិក្សា', 'name' => 'កញ្ញា. គីណា ម៉ាថាវី'],
            ['heading' => 'ការិយាល័យសិក្សា', 'position' => '', 'name' => 'លោក. ឈឹម គឹមលី'],
        ];
        $this->putJson($this->url('/score-signers'), ['signers' => $signers])->assertOk()->assertJsonPath('data.1.name', 'លោក សុខ ចាន់');
        $this->putJson($this->url('/score-signers'), ['signers' => array_slice($signers, 0, 3)])->assertUnprocessable();
        $this->getJson($this->url(''))->assertJsonPath('data.score_signers.3.name', 'លោក. ឈឹម គឹមលី');

        $response = $this->get($this->url('/export/score'))->assertOk();
        $file = $response->baseResponse->getFile()->getPathname();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($file));
        $this->assertNotFalse($zip->getFromName('xl/media/logo_wu.png'));
        $this->assertNotFalse($zip->getFromName('xl/media/stamp-exam.png'));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $this->assertStringContainsString('<mergeCell ref="A5:G5"', $sheet);
        foreach (['គោត្តនាម-នាម', 'ពិន្ទុ', '/100', '៣០ កញ្ញា ២០២៦', 'ហត្ថលេខាសាស្ត្រាចារ្យ', 'ការិយាល័យសិក្សា', 'Principles of Accounting', 'លោក សុខ ចាន់', 'ពិនិត្យដោយ', 'កញ្ញា. គីណា ម៉ាថាវី', 'លោក. ឈឹម គឹមលី'] as $text) {
            $this->assertStringContainsString($text, $sheet);
        }
        $this->assertStringNotContainsString('អក្សរឡាតាំង', $sheet);
        $zip->close();
    }

    public function test_lock_requires_no_problems_and_blocks_board_changes(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);

        // A seat above the room's capacity (e.g. from a damaged import) is a problem.
        ExamAssignment::first()->update(['seat_no' => 41]);
        $this->getJson($this->url('/check'))->assertOk()->assertJsonPath('data.problems.0.type', 'capacity');
        $this->postJson($this->url('/lock'))->assertUnprocessable();

        ExamAssignment::first()->update(['seat_no' => 3]);
        $warnings = $this->getJson($this->url('/check'))->assertOk()->json('data.warnings');
        $this->assertSame('waiting', $warnings[0]['type']);
        $this->postJson($this->url('/lock'))->assertOk()->assertJsonPath('status', 'locked');
        $this->deleteJson($this->url('/assignments/'.ExamAssignment::first()->id))->assertUnprocessable();
    }

    public function test_place_is_refused_while_locked(): void
    {
        $this->importPaid();
        $this->postJson($this->url('/lock'))->assertOk();
        $s = ExamSubject::where('name_en', 'Microeconomics')->first();
        $this->postJson($this->url('/place'), ['subject_id' => $s->id, 'day_id' => $this->day(), 'time_slot_id' => $this->slot()])
            ->assertUnprocessable();
        $this->postJson($this->url('/unlock'))->assertOk()->assertJsonPath('status', 'draft');
    }

    public function test_add_after_lock_uses_the_subjects_time_and_never_moves_others(): void
    {
        $this->import(self::FILE);
        $accounting = ExamSubject::where('name_en', 'Principles of Accounting')->first();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 1]);
        $second = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A102', 'capacity' => 5]);

        // One student paid before the lock and placed at slot 3.
        $first = ExamRegistration::where('exam_subject_id', $accounting->id)->orderBy('id')->first();
        $first->update(['is_paid' => true]);
        $this->place('Principles of Accounting', 2, [$room->id]);
        $before = ExamAssignment::first()->only(['exam_room_id', 'seat_no', 'exam_time_slot_id']);
        $this->postJson($this->url('/lock'))->assertOk();

        // The other student pays late.
        $late = ExamRegistration::where('exam_subject_id', $accounting->id)->where('id', '!=', $first->id)->first();
        $this->putJson($this->url("/registrations/{$late->id}/payment"), ['is_paid' => true])->assertOk();

        $preview = $this->getJson($this->url('/late-additions'))->assertOk()->json('data');
        $this->assertTrue($preview[0]['ok']);
        $this->assertSame('13:00 - 14:30', $preview[0]['place']['time']);
        $this->assertSame('A102', $preview[0]['place']['room'], 'A101 is full, so the next room with space is used.');

        $this->postJson($this->url('/late-additions'), ['registration_ids' => [$late->id]])->assertOk()->assertJsonPath('placed', 1);
        $added = ExamAssignment::where('exam_registration_id', $late->id)->first();
        $this->assertTrue($added->added_after_lock);
        $this->assertSame($before, ExamAssignment::where('exam_registration_id', $first->id)->first()->only(['exam_room_id', 'seat_no', 'exam_time_slot_id']));

        // A subject with no exam time yet cannot be added after the lock.
        $econ = ExamRegistration::whereHas('subject', fn ($q) => $q->where('name_en', 'Microeconomics'))->first();
        $this->putJson($this->url("/registrations/{$econ->id}/payment"), ['is_paid' => true])->assertOk();
        $preview = collect($this->getJson($this->url('/late-additions'))->json('data'))->firstWhere('registration_id', $econ->id);
        $this->assertFalse($preview['ok']);
        $this->assertStringContainsString('no exam time yet', $preview['reason']);
    }

    // ---- Attendance, roster, printing ----------------------------------------------------------------

    public function test_roster_counts_present_and_delay_after_attendance_is_saved(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $sokDara = Lecturer::where('name_en', 'Dr. Sok Dara')->first();
        $sokDara->update(['code' => 'L-0012', 'name_kh' => 'សុខ ដារា']);
        $this->place('Principles of Accounting', 0, [$room->id]);
        $this->place('Microeconomics', 1, [$room->id]);

        $roster = $this->getJson($this->url('/roster'))->assertOk()->json('data');
        $day = $roster['days'][0];
        $this->assertSame('ថ្ងៃសៅរ៍ ៧រោច ខែភទ្របទ ឆ្នាំមមី អដ្ឋស័ក ពុទ្ធសករាជ ២៥៧០', $day['lunar_text']);
        $this->assertSame('ត្រូវនឹងថ្ងៃទី៣ ខែតុលា ឆ្នាំ២០២៦', $day['solar_text']);
        $this->assertSame(['Principles of Accounting', 'Microeconomics'], array_column($day['rows'], 'subject'), 'Sorted by lecturer name A-Z.');
        $names = array_column($day['rows'], 'lecturer');
        $sorted = $names;
        sort($sorted);
        $this->assertSame($sorted, $names);
        $this->assertSame('សុខ ដារា', $day['rows'][1]['lecturer']);
        $this->assertSame('L-0012', $day['rows'][1]['lecturer_code']);
        $this->assertNull($day['rows'][0]['sheets'], 'No number until attendance is saved.');

        $sectionId = $day['rows'][0]['section_id']; // Principles of Accounting
        $students = $this->getJson($this->url("/sections/{$sectionId}/attendance"))->assertOk()->json('data.students');
        $this->assertSame([1, 2], array_column($students, 'seat'));
        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [
            $students[0]['assignment_id'] => 'reject',
            $students[1]['assignment_id'] => 'delay',
        ]])->assertOk();

        $roster = $this->getJson($this->url('/roster'))->json('data');
        $this->assertSame(1, $roster['days'][0]['rows'][0]['sheets'], 'Delay counts, Reject does not.');

        // The stepper's Print + Attendance checks: 1 of 2 rooms saved, then Finalize saves the other one.
        $this->getJson($this->url())->assertJsonPath('data.sections_count', 2)->assertJsonPath('data.attendance_saved_count', 1);
        $this->postJson($this->url('/sections/finalize-attendance'))->assertOk()->assertJsonPath('data.finalized', 1);
        $this->getJson($this->url())->assertJsonPath('data.attendance_saved_count', 2);

        // Signers: defaults first, then the saved ones, which a new period also starts from.
        // Four blocks; the third starts blank and the preparer is last.
        $this->assertCount(4, $roster['signers']);
        $this->assertSame('', $roster['signers'][2]['name']);
        $this->assertSame('ថៃ ងួនឡេង', $roster['signers'][3]['name']);
        $signers = $roster['signers'];
        $signers[3]['name'] = 'សុខ ចាន់';
        $this->putJson($this->url('/roster-signers'), ['signers' => $signers])->assertOk()->assertJsonPath('data.3.name', 'សុខ ចាន់');
        $this->assertSame('សុខ ចាន់', $this->getJson($this->url('/roster'))->json('data.signers.3.name'));
        $this->putJson($this->url('/roster-signers'), ['signers' => array_slice($signers, 0, 3)])->assertUnprocessable();

        // Saved before there were four blocks: the old preparer moves to the last block, the new one is blank.
        ExamPeriod::query()->update(['roster_signers' => json_encode([$signers[0], $signers[1], $signers[3]])]);
        $old = $this->getJson($this->url('/roster'))->json('data.signers');
        $this->assertSame(['', 'សុខ ចាន់'], [$old[2]['heading'], $old[3]['name']]);

        // A filled third block is printed in Excel too.
        $signers[2] = ['heading' => 'ពិនិត្យដោយ', 'position' => 'ការិយាល័យហិរញ្ញវត្ថុ', 'name' => 'លោក. ចាន់ ធី'];
        $this->putJson($this->url('/roster-signers'), ['signers' => $signers])->assertOk();

        // Everyone in a room absent -> sheets 0 -> the row is light red in Excel; the footer carries the signers.
        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [
            $students[0]['assignment_id'] => 'reject',
            $students[1]['assignment_id'] => 'reject',
        ]])->assertOk();
        $this->assertSame(0, $this->getJson($this->url('/roster'))->json('data.days.0.rows.0.sheets'));
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($this->get($this->url('/export/roster'))->assertOk()->baseResponse->getFile()->getPathname()));
        $this->assertStringContainsString('FFC7CE', $zip->getFromName('xl/styles.xml'));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        foreach (['សុខ ចាន់', 'បានឃើញ និង ឯកភាព', 'ទទួលវិញ្ញាសាដោយ', 'ពិនិត្យដោយ', 'លោក. ចាន់ ធី', 'សាស្ត្រាចារ្យ'] as $text) {
            $this->assertStringContainsString($text, $sheet);
        }
        $zip->close();

        // Corrected lunar text wins; clearing it goes back to the calculated one.
        $this->putJson($this->url("/days/{$this->day()}/lunar-date"), ['lunar_date_text' => 'ថ្ងៃសៅរ៍ ៨រោច'])->assertOk()
            ->assertJsonPath('data.days.0.lunar_text', 'ថ្ងៃសៅរ៍ ៨រោច');
    }

    public function test_scores_are_entered_only_for_paid_students_who_sat_the_exam(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);
        $sectionId = $this->getJson($this->url('/sections'))->json('data.0.id');
        [$absent, $present] = $this->getJson($this->url("/sections/{$sectionId}/scores"))->assertOk()->json('data.students');

        // Absence is unknown until the room's attendance is saved, so no score can be entered yet.
        $this->putJson($this->url("/sections/{$sectionId}/scores"), ['scores' => [$present['assignment_id'] => 80]])->assertUnprocessable();

        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [$absent['assignment_id'] => 'reject']])->assertOk();
        $students = $this->getJson($this->url("/sections/{$sectionId}/scores"))->json('data.students');
        $this->assertSame([false, true], array_column($students, 'can_score'));

        // An absent student is refused, and nothing in that save is stored.
        $this->putJson($this->url("/sections/{$sectionId}/scores"), ['scores' => [
            $absent['assignment_id'] => 50, $present['assignment_id'] => 80,
        ]])->assertUnprocessable()->assertJsonValidationErrors("scores.{$absent['assignment_id']}");
        $this->assertNull(ExamAssignment::find($present['assignment_id'])->score);

        // Out of 100, at most 2 decimals.
        $this->putJson($this->url("/sections/{$sectionId}/scores"), ['scores' => [$present['assignment_id'] => 101]])->assertUnprocessable();
        $this->putJson($this->url("/sections/{$sectionId}/scores"), ['scores' => [$present['assignment_id'] => 7.555]])->assertUnprocessable();

        $this->putJson($this->url("/sections/{$sectionId}/scores"), ['scores' => [$present['assignment_id'] => 87.5, $absent['assignment_id'] => null]])
            ->assertOk()->assertJsonPath('data.students.1.score', 87.5);
        $this->getJson($this->url('/sections'))->assertJsonPath('data.0.scorable', 1)->assertJsonPath('data.0.scored', 1);
        $this->getJson($this->url())->assertJsonPath('data.scores_saved_count', 1);

        // Score results Excel: the score as a number, the absent student marked Absent with no score.
        $sheet = $this->sheetXml($this->get($this->url('/export/score-results?section_id='.$sectionId))->assertOk());
        $this->assertStringContainsString('87.5', $sheet);
        $this->assertStringContainsString('Absent', $sheet);
        $this->assertStringContainsString($present['student_code'], $sheet);

        // Marking a scored student absent afterwards clears their score.
        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [$present['assignment_id'] => 'reject']])->assertOk();
        $this->assertNull(ExamAssignment::find($present['assignment_id'])->score);

        // A seat whose subject is not paid (only possible by a direct data change) is neither listed nor scored.
        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [$present['assignment_id'] => 'present']])->assertOk();
        ExamAssignment::find($present['assignment_id'])->registration->update(['is_paid' => false]);
        $this->assertCount(1, $this->getJson($this->url("/sections/{$sectionId}/scores"))->json('data.students'));
        $this->putJson($this->url("/sections/{$sectionId}/scores"), ['scores' => [$present['assignment_id'] => 60]])
            ->assertUnprocessable()->assertJsonValidationErrors("scores.{$present['assignment_id']}");
        $this->assertStringNotContainsString($present['student_code'], $this->sheetXml($this->get($this->url('/export/score-results'))->assertOk()));
    }

    public function test_lecturer_payment_pays_present_and_delay_papers_at_the_chosen_price(): void
    {
        $this->importPaid();
        $a101 = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 1]);
        $a102 = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A102', 'capacity' => 40]);
        // Principles of Accounting (2 students) is split over two rooms: one row, both rooms added together.
        $this->place('Principles of Accounting', 0, [$a101->id, $a102->id]);
        $this->place('Microeconomics', 1, [$a102->id]);
        $accounting = ExamSubject::where('name_en', 'Principles of Accounting')->first();
        $chanSophea = Lecturer::where('name_en', 'Chan Sophea')->first();

        // Attendance not saved: no papers and no total yet, even with a price.
        $this->putJson($this->url('/lecturer-pay/price'), ['price' => 0.5])->assertOk();
        $day = $this->getJson($this->url('/lecturer-pay?day_id='.$this->day()))->assertOk()->json('data.days.0');
        $this->assertCount(2, $day['rows']);
        $this->assertNull($day['rows'][0]['papers']);
        $this->assertSame(2, $day['incomplete_rows']);

        // One Present + one Reject in Accounting -> 1 paper; Microeconomics finalized (Present) -> 1 paper.
        $sections = $this->getJson($this->url('/sections'))->json('data');
        foreach ($sections as $section) {
            $students = $this->getJson($this->url("/sections/{$section['id']}/attendance"))->json('data.students');
            $marks = [];
            foreach ($students as $st) {
                $marks[$st['assignment_id']] = $st['student_code'] === 'WU23-0203' && $section['subject'] === 'Principles of Accounting' ? 'reject' : 'delay';
            }
            $this->putJson($this->url("/sections/{$section['id']}/attendance"), ['attendance' => $marks])->assertOk();
        }

        $pay = $this->getJson($this->url('/lecturer-pay'))->json('data');
        $rows = collect($pay['days'][0]['rows'])->keyBy('subject');
        $this->assertSame(1, $rows['Principles of Accounting']['papers'], 'Delay is paid, Reject is not.');
        $this->assertSame(2, $rows['Principles of Accounting']['rooms']);
        $this->assertEquals(0.5, $rows['Principles of Accounting']['total']);
        $this->assertEquals(1.0, $pay['amount']);
        $this->assertSame('USD', $pay['currency']);

        // A subject + lecturer's own price wins over the period's price; clearing both removes it.
        $this->putJson($this->url('/lecturer-pay/rate'), [
            'subject_id' => $accounting->id, 'lecturer_id' => $chanSophea->id, 'price' => 2.25, 'note' => 'Long paper',
        ])->assertOk();
        $rows = collect($this->getJson($this->url('/lecturer-pay'))->json('data.days.0.rows'))->keyBy('subject');
        $this->assertEquals(2.25, $rows['Principles of Accounting']['total']);
        $this->assertSame('Long paper', $rows['Principles of Accounting']['note']);
        $this->assertEquals(0.5, $rows['Microeconomics']['price']);

        $this->putJson($this->url('/lecturer-pay/price'), ['price' => 1.234])->assertUnprocessable();
        $this->putJson($this->url('/lecturer-pay/rate'), ['subject_id' => $accounting->id, 'lecturer_id' => Lecturer::where('name_en', 'Keo Vanna')->first()->id, 'price' => 1])
            ->assertUnprocessable();
        // Price changes are in the period's change log.
        $log = \App\Models\ActivityLog::where('subject_type', (new ExamPeriod)->getMorphClass())->where('subject_id', $this->period['id']);
        $this->assertSame(1, (clone $log)->where('record_type', 'ExamLecturerPayRate')->count());
        $this->assertSame(1, (clone $log)->where('record_type', 'ExamPeriod')->where('properties', 'like', '%lecturer_pay_price%')->count());

        // Excel: the dollar amounts and the Khmer headers; then the override is removed.
        $sheet = $this->sheetXml($this->get($this->url('/export/lecturer-pay'))->assertOk());
        foreach (['តម្លៃសរុប', 'ចំនួនច្បាប់វិញ្ញាសា', 'Long paper', 'សរុប'] as $text) {
            $this->assertStringContainsString($text, $sheet);
        }
        $this->putJson($this->url('/lecturer-pay/rate'), ['subject_id' => $accounting->id, 'lecturer_id' => $chanSophea->id, 'price' => null, 'note' => ''])->assertOk();
        $this->assertSame(0, \App\Models\Exam\ExamLecturerPayRate::count());
        $this->getJson($this->url())->assertJsonPath('data.lecturer_pay_price', 0.5);
    }

    public function test_attendance_summary_counts_present_late_absent_and_lists_the_absent(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);
        $this->place('Microeconomics', 1, [$room->id]);

        // Nothing saved yet: every exam is "not recorded", nobody is absent.
        $this->getJson($this->url('/attendance-summary'))->assertOk()
            ->assertJsonPath('data.total', 3)->assertJsonPath('data.total_students', 3)
            ->assertJsonPath('data.not_recorded', 3)->assertJsonPath('data.absent', 0);

        $sectionId = collect($this->getJson($this->url('/sections'))->json('data'))->firstWhere('subject', 'Principles of Accounting')['id'];
        [$first, $second] = $this->getJson($this->url("/sections/{$sectionId}/attendance"))->json('data.students');
        $this->putJson($this->url("/sections/{$sectionId}/attendance"), ['attendance' => [
            $first['assignment_id'] => 'reject', $second['assignment_id'] => 'delay',
        ]])->assertOk();

        $summary = $this->getJson($this->url('/attendance-summary?day_id='.$this->day()))->assertOk()->json('data');
        $this->assertSame([3, 0, 1, 1, 1, 1], [$summary['total'], $summary['present'], $summary['delay'], $summary['absent'], $summary['absent_students'], $summary['not_recorded']]);
        $this->assertSame($first['student_code'], $summary['absent_list'][0]['student_code']);
        $this->assertSame('Principles of Accounting', $summary['absent_list'][0]['subject']);
        $accounting = collect($summary['by_subject'])->firstWhere('subject', 'Principles of Accounting');
        $this->assertSame([2, 0, 1, 1, 0], [$accounting['total'], $accounting['present'], $accounting['delay'], $accounting['absent'], $accounting['not_recorded']]);

        // Excel, separate from the roster: a Summary sheet and an Absent students sheet.
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($this->get($this->url('/export/attendance-summary'))->assertOk()->baseResponse->getFile()->getPathname()));
        $workbook = $zip->getFromName('xl/workbook.xml');
        $this->assertStringContainsString('name="Summary"', $workbook);
        $this->assertStringContainsString('name="Absent students"', $workbook);
        $absentSheet = $zip->getFromName('xl/worksheets/sheet2.xml').($zip->getFromName('xl/sharedStrings.xml') ?: '');
        $this->assertStringContainsString($first['student_code'], $absentSheet);
        $zip->close();

        // Another day has none of these exams.
        $this->getJson($this->url('/attendance-summary?day_id='.$this->day(1)))->assertJsonPath('data.total', 0);
    }

    public function test_print_rows_are_sorted_and_filterable_and_exports_download(): void
    {
        $this->importPaid();
        $room = ExamRoom::create(['campus_id' => $this->period['campus_id'], 'code' => 'A101', 'capacity' => 40]);
        $this->place('Principles of Accounting', 0, [$room->id]);
        $this->place('Business English II', 1, [$room->id]);

        $rows = $this->getJson($this->url('/rows'))->assertOk()->json('data');
        $this->assertSame(['Business English II', 'Business English II', 'Principles of Accounting', 'Principles of Accounting'], array_column($rows, 'subject'));

        $one = ExamCandidate::where('student_code', 'WU23-0203')->first();
        $this->getJson($this->url("/rows?candidate_id={$one->id}"))->assertOk()->assertJsonCount(2, 'data');
        $this->getJson($this->url('/rows?batch=99'))->assertOk()->assertJsonCount(0, 'data');

        $this->get($this->url('/export/schedule'))->assertOk();
        $roster = $this->get($this->url('/export/roster'))->assertOk();
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($roster->baseResponse->getFile()->getPathname()));
        $this->assertNotFalse($zip->getFromName('xl/media/logo_wu.png'));
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $this->assertStringContainsString('<mergeCell ref="A5:M5"', $sheet);
        $this->assertStringContainsString('orientation="landscape"', $sheet);
        $this->assertMatchesRegularExpression('/<pageMargins[^>]*left="0.25"/', $sheet);
        $this->assertStringContainsString('ចំនួនកិច្ចការប្រឡងទទួលបាន', $sheet);
        $zip->close();

        // Every exam export uses Khmer OS Siemreap only (registrar's rule, see ExcelFormat).
        foreach (['schedule', 'attendance', 'room', 'score', 'roster', 'attendance-results', 'attendance-summary', 'score-results', 'students'] as $export) {
            $file = $this->get($this->url("/export/{$export}"))->assertOk()->baseResponse->getFile()->getPathname();
            $this->assertSame([ExcelFormat::FONT], $this->fontsInXlsx($file), "{$export} export");
        }
        $board = $this->getJson($this->url('/board'))->assertOk()->json('data');
        $this->assertSame(4, collect($board['cells'])->where('room_id', $room->id)->sum('used'));
        $this->assertSame(['Microeconomics'], array_column($board['waiting'], 'subject'));
    }

    public function test_check_warns_when_a_student_has_more_subjects_than_exam_times(): void
    {
        $this->importPaid();

        // Plenty of days and slots: no warning.
        $types = collect($this->getJson($this->url('/check'))->assertOk()->json('data.warnings'))->pluck('type');
        $this->assertFalse($types->contains('too_many_subjects'));

        // One day with one slot gives one exam time, but Sok Pisith and Ly Vichet have two subjects each.
        ExamDay::whereKeyNot($this->day(0))->delete();
        ExamTimeSlot::whereKeyNot($this->slot(0))->delete();
        $warnings = collect($this->getJson($this->url('/check'))->assertOk()->json('data.warnings'))->where('type', 'too_many_subjects');
        $this->assertCount(2, $warnings);
        $this->assertStringContainsString('WU23-0145', $warnings->first()['message']);
        $this->assertStringContainsString('Add an exam day or time slot', $warnings->first()['message']);
    }
}
