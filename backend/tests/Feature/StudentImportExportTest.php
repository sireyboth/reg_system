<?php

namespace Tests\Feature;

use App\Models\Major;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\XLSX\Reader;
use OpenSpout\Writer\XLSX\Writer;
use Tests\TestCase;

class StudentImportExportTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    /** Header exactly like the registration office's sheet: Y1S1.. repeated, blank headers. */
    private function header(): array
    {
        $terms = ['Y1S1', 'Y1S2', 'Y2S1', 'Y2S2', 'Y3S1', 'Y3S2', 'Y4S1', 'Y4S2', 'Y5S1', 'Y5S2'];

        return [
            'N.O', 'Batch', 'Khmer Name', 'English Name', 'Sex', 'ID', 'Date of Birth', 'Age', 'Degree Type', 'Shift', 'Faculty',
            'Majors / Skills', 'Nationality', 'Campus', 'Personal', 'Father', 'Mother', ...$terms, 'GROUP', 'Intake', 'Status', ...$terms,
            'Date Register', 'Absent', 'PAID From ACC', 'មកពីសាលា', 'ជំនាញចាស់', 'ជំនាញថ្មី', 'ឆ្នាំទី', 'ឆមាសទី', 'មកពីវិទ្យាល័យ',
            'ប្រភេទថ្នាក់', 'លទ្ធផលជាប់/ធ្លាក់', 'ឆ្នាំ', 'លេខសញ្ញាបត្រ', 'និន្ទេស', "លំដាប់ពិន្ទុ\nរួម", 'ទីកន្លែងកំណើត', 'អាសយដ្ឋាន',
            'មុខរបរនិស្សិត', 'ស្ថានភាពគ្រួសារ', 'ក្រសួង', 'សម្តេច', 'សាលា', null, 'ដែលអោយ', 'Year', 'Semester', 'Account Approved
Dro/Deff/Move/Out/Graduate', null,
            'All infor. of st. take note in this column.', null,
        ];
    }

    /** A row in the sheet's column order, built from named values. */
    private function row(array $v): array
    {
        $row = array_fill(0, count($this->header()), null);
        $set = function (int $i, $value) use (&$row) {
            $row[$i] = $value;
        };
        $set(0, 1);
        $set(1, $v['batch'] ?? 'B24');
        $set(2, $v['kh'] ?? 'សុខ ដារ៉ា');
        $set(3, $v['en'] ?? 'SOK DARA');
        $set(4, $v['sex'] ?? 'M');
        $set(5, $v['id'] ?? 22909);
        $set(6, $v['dob'] ?? 39327);             // Excel serial = 2007-09-02
        $set(8, 'Associate');
        $set(9, 'Evening');
        $set(10, $v['faculty'] ?? 'Management and Hotel-Tourism');
        $set(11, $v['major'] ?? 'Marketing');
        $set(12, 'Khmer');
        $set(13, 'Toul Kork');
        $set(14, '096366503');
        $set(15, 969825260);                      // lost its leading 0
        $set(17, array_key_exists('y1s1', $v) ? $v['y1s1'] : 'Active');
        $set(19, $v['y2s1'] ?? null);
        $set(27, 'A');
        $set(28, 1);
        $set(29, $v['status'] ?? 'New');
        $set(30, array_key_exists('y1s1', $v) && $v['y1s1'] === null ? null : 46210.33388024305); // Y1S1 register date 2026-07-07 08:00
        $set(32, isset($v['y2s1']) ? 46300.5 : null); // Y2S1 register date 2026-10-05 12:00
        $set(40, 46209);
        $set(41, 'Absent');
        $set(42, 'Semester');
        $set(48, 'វិ.ឫស្សីកែវ');
        $set(49, 'វិទ្យាសាស្រ្តសង្គម');
        $set(50, 'Pass Bac II');
        $set(51, 2025);
        $set(53, 'E:');
        $set(54, 77.667);
        $set(61, 0.15);                           // សាលា discount
        $set(62, 'Grade');                        // blank header: scholarship type
        $set(64, 'I');
        $set(65, 'I');
        $set(63, 'Mr. Dara');                     // ដែលអោយ: no longer kept, ignored
        $set(66, 'Approved');                     // Account Approved Dro/Deff/Move/Out/Graduate
        $set(67, 46311);                          // blank header: account approved date
        $set(68, $v['note'] ?? 'Registered by Reaksa');

        return $row;
    }

    private function sheet(array $rows, ?array $header = null): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'imp').'.xlsx';
        $writer = new Writer;
        $writer->openToFile($path);
        $writer->addRow(Row::fromValues($header ?? $this->header()));
        foreach ($rows as $row) {
            $writer->addRow(Row::fromValues($row));
        }
        $writer->close();

        return new UploadedFile($path, 'students.xlsx', null, null, true);
    }

    private function import(UploadedFile $file, string $mode = 'create', bool $dryRun = false)
    {
        return $this->actingAs($this->admin)->post('/api/students/import', [
            'file' => $file, 'mode' => $mode, 'dry_run' => $dryRun ? '1' : '0',
        ], ['Accept' => 'application/json']);
    }

    public function test_dry_run_reports_without_saving(): void
    {
        $this->import($this->sheet([$this->row([])]), dryRun: true)
            ->assertOk()
            ->assertJsonPath('dry_run', true)
            ->assertJsonPath('created', 1)
            ->assertJsonPath('created_setup.Majors.0', 'Marketing')
            ->assertJsonPath('created_setup.Batches.0', 'B24');

        $this->assertSame(0, Student::count());
        $this->assertSame(0, Major::count());
    }

    public function test_import_reads_every_column_of_the_sheet(): void
    {
        $this->import($this->sheet([$this->row([])]))->assertOk()->assertJsonPath('created', 1)->assertJsonPath('failed', 0);

        $s = Student::with('previousEducation', 'scholarships', 'termRecords', 'major.faculty', 'intake', 'paidOption', 'absentOption')->sole();
        $this->assertSame('0022909', $s->student_code);
        $this->assertSame('2007-09-02', $s->date_of_birth->toDateString());
        $this->assertSame('2026-07-06', $s->registered_at->toDateString());
        $this->assertSame('0969825260', $s->father_phone);
        $this->assertSame('new', $s->status);
        $this->assertSame('Management and Hotel-Tourism', $s->major->faculty->name_en);
        $this->assertSame('Intake 1', $s->intake->name_en);
        $this->assertSame('Semester', $s->paidOption->name_en);
        $this->assertSame('Absent', $s->absentOption->name_en);
        $this->assertSame([1, 1], [$s->current_year_level, $s->current_semester]);

        $term = $s->termRecords->sole();
        $this->assertSame('active', $term->status);
        $this->assertSame('2026-07-07 08:00', $term->registered_at->format('Y-m-d H:i'));

        $this->assertSame('social', $s->previousEducation->track);
        $this->assertSame('pass', $s->previousEducation->exam_result);
        $this->assertSame('E', $s->previousEducation->grade);
        $this->assertSame('77.667', $s->previousEducation->overall_score);

        $scholarship = $s->scholarships->sole();
        $this->assertSame(['school', '15%', 'Grade', 1, 1], [
            $scholarship->source, $scholarship->discount, $scholarship->scholarship_type,
            $scholarship->year_level, $scholarship->semester,
        ]);

        $this->assertSame('approved', $s->accountApprovalOption->code);
        $this->assertSame('2026-10-16', $s->account_approved_at->toDateString());
    }

    public function test_same_id_in_two_majors_is_allowed_but_exact_duplicates_are_rejected(): void
    {
        $response = $this->import($this->sheet([
            $this->row(['major' => 'Computer Science', 'faculty' => 'Science and Technologies']),
            $this->row(['major' => 'English for Communication', 'faculty' => 'Arts, Humanities and Languages']),
            $this->row(['major' => 'Computer Science', 'faculty' => 'Science and Technologies']), // exact repeat of row 2
            $this->row(['id' => '']),
        ]))->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('failed', 2)
            ->assertJsonPath('errors.0.row', 4)
            ->assertJsonPath('errors.1.messages.0', 'ID is missing.');

        $this->assertStringContainsString('row 2', $response->json('errors.0.messages.0'));
        $this->assertSame(2, Student::where('student_code', '0022909')->count());
    }

    public function test_reimport_rejects_existing_rows_in_create_mode_and_updates_them_in_update_mode(): void
    {
        $this->import($this->sheet([$this->row([])]))->assertJsonPath('created', 1);

        $message = $this->import($this->sheet([$this->row([])]))
            ->assertJsonPath('failed', 1)->json('errors.0.messages.0');
        $this->assertStringContainsString('already registered in major "Marketing", batch B24', $message);
        $this->assertStringContainsString('Semester Y1S1 is already registered there.', $message);

        // The Status column does not make it another registration.
        $this->import($this->sheet([$this->row(['status' => 'Old'])]))->assertJsonPath('failed', 1);

        $this->import($this->sheet([$this->row(['en' => 'SOK DARA NEW', 'y1s1' => 'Retake Subject'])]), 'update')
            ->assertJsonPath('updated', 1)->assertJsonPath('failed', 0);

        $s = Student::with('termRecords')->sole();
        $this->assertSame('SOK DARA NEW', $s->name_en);
        $this->assertSame('retake_subject', $s->termRecords->sole()->status);
    }

    public function test_same_id_and_major_in_another_batch_is_a_new_registration(): void
    {
        // Left B21 (Dropout), came back in B22 (Re-enrolled): two registrations, each with its own history.
        $this->import($this->sheet([
            $this->row(['batch' => 'B21', 'y1s1' => 'Dropout']),
            $this->row(['batch' => 'B22', 'y1s1' => 'Re-enrolled']),
        ]))->assertOk()->assertJsonPath('created', 2)->assertJsonPath('failed', 0);

        $rows = Student::with(['batch', 'termRecords'])->where('student_code', '0022909')->get()->keyBy(fn ($s) => $s->batch->code);
        $this->assertSame(['B21', 'B22'], $rows->keys()->sort()->values()->all());
        $this->assertSame('dropout', $rows['B21']->termRecords->sole()->status);
        $this->assertSame('re_enrolled', $rows['B22']->termRecords->sole()->status);
    }

    public function test_batches_before_b24_keep_the_old_major_name(): void
    {
        $tesol = 'Teaching English to Speakers of Other Languages';
        $this->import($this->sheet([
            $this->row(['id' => '0011111', 'batch' => 'B23', 'major' => $tesol, 'faculty' => 'Arts, Humanities and Languages']),
            $this->row(['id' => '0022222', 'batch' => 'B24', 'major' => $tesol, 'faculty' => 'Arts, Humanities and Languages']),
            $this->row(['id' => '0033333', 'batch' => 'b21', 'major' => 'hotel tourism management']),
        ]))->assertOk()->assertJsonPath('created', 3);

        $majorOf = fn (string $id) => Student::where('student_code', $id)->sole()->major->name_en;
        $this->assertSame('TESOL', $majorOf('0011111'));
        $this->assertSame($tesol, $majorOf('0022222'));
        $this->assertSame('Tourism', $majorOf('0033333'));

        // Importing the B23 file again finds the same registration instead of a second one under the new name.
        $this->import($this->sheet([
            $this->row(['id' => '0011111', 'batch' => 'B23', 'major' => $tesol, 'faculty' => 'Arts, Humanities and Languages']),
        ]))->assertOk()->assertJsonPath('created', 0)->assertJsonPath('failed', 1);
        $this->assertSame(1, Student::where('student_code', '0011111')->count());
    }

    public function test_same_batch_rows_combine_by_semester_and_reject_a_semester_filled_twice(): void
    {
        $response = $this->import($this->sheet([
            $this->row(['y1s1' => 'Active']),
            $this->row(['y1s1' => null, 'y2s1' => 'Active']),     // other semester: joins row 2's registration
            $this->row(['y1s1' => 'Dropout']),                    // Y1S1 again: refused, whatever the status
        ]))->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('updated', 1)
            ->assertJsonPath('failed', 1)
            ->assertJsonPath('errors.0.row', 4);
        $this->assertStringContainsString('row 2 of this file has the same ID, Major and Batch and also fills Y1S1', $response->json('errors.0.messages.0'));

        $s = Student::with('termRecords')->sole();
        $this->assertSame(['Y1S1' => 'active', 'Y2S1' => 'active'],
            $s->termRecords->mapWithKeys(fn ($t) => ["Y{$t->year_level}S{$t->semester}" => $t->status])->all());
        $this->assertSame([2, 1], [$s->current_year_level, $s->current_semester]);

        // A later file with no semester for that registration has nothing to add.
        $this->import($this->sheet([$this->row(['y1s1' => null])]))->assertJsonPath('failed', 1);
        $this->assertSame(1, Student::count());
    }

    public function test_a_later_file_adds_a_new_semester_to_the_existing_registration(): void
    {
        $this->import($this->sheet([$this->row([])]))->assertJsonPath('created', 1);

        // Create mode, same ID + Major + Batch, a new semester: joined to the record, its details untouched.
        $response = $this->import($this->sheet([$this->row(['en' => 'CHANGED', 'y1s1' => null, 'y2s1' => 'Unpaid'])]))
            ->assertOk()->assertJsonPath('failed', 0)->assertJsonPath('created', 0);
        $this->assertStringContainsString('semester Y2S1 added to that registration', json_encode($response->json('warnings')));

        $s = Student::with('termRecords')->sole();
        $this->assertSame('SOK DARA', $s->name_en);
        $this->assertSame(['active', 'unpaid'], $s->termRecords->sortBy('year_level')->pluck('status')->values()->all());
        $this->assertSame([2, 1], [$s->current_year_level, $s->current_semester]);
    }

    public function test_bad_values_become_warnings_not_failures(): void
    {
        $this->import($this->sheet([$this->row(['dob' => '29 October 0208'])]))
            ->assertJsonPath('created', 1)
            ->assertJsonPath('warning_rows', 1)
            ->assertJsonPath('warnings.0.messages.0', 'Date of Birth "29 October 0208" is not a valid date; left blank.');

        $this->assertNull(Student::sole()->date_of_birth);
    }

    public function test_rejected_rows_come_back_with_their_cells_and_a_clear_reason(): void
    {
        $response = $this->import($this->sheet([$this->row([]), $this->row(['id' => 22910, 'sex' => 'X'])]), dryRun: true)
            ->assertOk()
            ->assertJsonPath('created', 1)
            ->assertJsonPath('failed', 1)
            ->assertJsonPath('headers.5', 'ID')
            ->assertJsonPath('errors.0.row', 3)
            ->assertJsonPath('errors.0.messages.0', 'Sex "X" is not valid: write M or F.');

        $values = $response->json('errors.0.values');
        $this->assertSame(['X', '22910', 'SOK DARA'], [$values[4], $values[5], $values[3]]);
    }

    public function test_a_row_the_database_refuses_is_reported_and_the_rest_still_import(): void
    {
        DB::unprepared("CREATE TRIGGER refuse_boom BEFORE INSERT ON students WHEN NEW.student_code = '0099999'
            BEGIN SELECT RAISE(ABORT, 'refused for test'); END");

        $this->import($this->sheet([$this->row([]), $this->row(['id' => 99999]), $this->row(['id' => 22911])]))
            ->assertOk()
            ->assertJsonPath('created', 2)
            ->assertJsonPath('failed', 1)
            ->assertJsonPath('errors.0.row', 3)
            ->assertJsonPath('errors.0.student_code', '0099999');

        $this->assertEqualsCanonicalizing(['0022909', '0022911'], Student::pluck('student_code')->all());
    }

    public function test_wrong_file_layout_is_refused(): void
    {
        $this->import($this->sheet([['a', 'b']], ['Name', 'Phone']))
            ->assertUnprocessable()
            ->assertJsonPath('created', 0);
    }

    public function test_export_writes_the_sheet_layout_and_can_be_imported_again(): void
    {
        // A padded ID, as in the newer batches: it must come back with its leading zeros.
        $this->import($this->sheet([$this->row(['id' => '0022909'])]))->assertJsonPath('created', 1);
        $photoTime = now()->subDay()->startOfSecond();
        Student::query()->update(['photo_path' => 'student-photos/abc.jpg', 'photo_uploaded_at' => $photoTime]);

        $response = $this->actingAs($this->admin)->get('/api/students/export')->assertOk();
        $path = $response->getFile()->getPathname();
        $this->assertSame(['Khmer OS Siemreap'], $this->fontsInXlsx($path));
        $copy = tempnam(sys_get_temp_dir(), 'exp').'.xlsx';
        copy($path, $copy);

        $reader = new Reader;
        $reader->open($copy);
        $rows = [];
        foreach ($reader->getSheetIterator() as $sheet) {
            foreach ($sheet->getRowIterator() as $row) {
                $rows[] = $row->toArray();
            }
        }
        $reader->close();

        $this->assertCount(2, $rows);
        $this->assertSame('ID', $rows[0][5]);
        $this->assertSame('0022909', $rows[1][5]);
        $this->assertSame('Y1S1 Date', $rows[0][30]);
        $this->assertSame('SOK DARA', $rows[1][3]);
        $this->assertSame('0969825260', $rows[1][15]);
        $this->assertSame('15%', $rows[1][61]);

        // The exported file goes back in: in update mode nothing fails.
        $this->import(new UploadedFile($copy, 'export.xlsx', null, null, true), 'update')
            ->assertJsonPath('updated', 1)->assertJsonPath('failed', 0)->assertJsonPath('warning_rows', 0);

        // Nothing changed, so nothing is written: the export holds register times to the minute, and the
        // saved seconds stay (no "updated" entry in the Change log for every semester).
        $this->assertSame('2026-07-07 08:00:47', Student::sole()->termRecords->sole()->registered_at->toDateTimeString());
        $this->assertSame(0, DB::table('activity_logs')->where('event', 'updated')->whereIn('record_type', ['Student', 'StudentTermRecord'])->count());

        // The sheet has no photo column: updating a student never clears or replaces their ID photo.
        $student = Student::sole();
        $this->assertSame('0022909', $student->student_code);
        $this->assertSame('student-photos/abc.jpg', $student->photo_path);
        $this->assertTrue($photoTime->equalTo($student->photo_uploaded_at));

        $this->actingAs($this->admin)->get('/api/students/import/template')->assertOk();
    }

    public function test_import_and_export_need_their_permissions(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();

        $this->actingAs($staff)->post('/api/students/import', [], ['Accept' => 'application/json'])->assertForbidden();
        $this->actingAs($staff)->getJson('/api/students/export')->assertForbidden();
    }
}
