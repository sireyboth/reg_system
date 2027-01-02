<?php

namespace Tests\Feature;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\Attendance\AttendanceSession;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\LecturerSheetImporter;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\File;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer;
use Tests\TestCase;

/** attendance:import-sheets: a folder of the lecturers' own workbooks. */
class LecturerSheetImportTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private string $folder;

    private array $place;

    protected function setUp(): void
    {
        parent::setUp();
        // Friday 1 January 2027. The class meets on Mondays.
        CarbonImmutable::setTestNow(CarbonImmutable::parse('2027-01-01 03:00:00', 'UTC'));
        Carbon::setTestNow(CarbonImmutable::getTestNow());
        File::ensureDirectoryExists($this->folder = sys_get_temp_dir().'/sheets'.uniqid());
        $this->place = [
            'campus_id' => Campus::create(['code' => 'MAIN', 'name_en' => 'Main'])->id,
            'batch_id' => Batch::create(['code' => 'B24', 'name_en' => 'Batch 24'])->id,
            'shift_id' => Shift::firstOrCreate(['code' => 'MOR'], ['name_en' => 'Morning'])->id,
        ];
        $this->student('0030001', 'SOK DARA', 'active');
        $this->student('0030002', 'CHAN VANNA', 'unpaid');
        $this->student('0030372', 'PHA SOPHEAK', 'active');
        $this->student('0030327', 'LONG MONY', 'active');
        Lecturer::create(['code' => '100392', 'name_en' => 'BUNROEUN PICH']);
    }

    protected function tearDown(): void
    {
        File::deleteDirectory($this->folder);
        CarbonImmutable::setTestNow();
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function student(string $code, string $name, string $status): Student
    {
        $s = Student::factory()->create([...$this->place, 'student_code' => $code, 'name_en' => $name, 'current_year_level' => 1, 'current_semester' => 1]);
        $s->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);

        return $s->refresh();
    }

    /** @param list<?string> $dates one per class day @param array<int, list<mixed>> $students [ID, name, one letter per class day] */
    private function sheet(string $lecturer, array $dates, array $students, string $file = '1-Monday.xlsx'): void
    {
        $double = fn (array $values) => array_merge(...array_map(fn ($v) => [$v ?? '', $v ?? ''], array_pad($values, 15, null)));
        $weeks = array_merge(...array_map(fn ($i) => ["Week {$i}", ''], range(1, 15)));
        $rows = [
            ['Academic Year 2026-2027'],
            ['Faculty', '', '', '', '', '', $lecturer, '506', 'Batch 24', '1', '1'],
            ['LAW', '', '', '', '', '', 'English I', 'Morning', '8:00 - 11:00 AM'],
            ['Term Starts: October 26, 2026', '', '', '', '', '', ...$double($dates)],
            ['Term Ends : February 26, 2027'],
            ['Nº', 'Name', 'SEX', 'ID', 'Major', 'Degree', ...$weeks, 'P', 'L', 'E', 'U'],
        ];
        foreach ($students as $i => $s) {
            $rows[] = [$i + 1, $s[1], 'F', $s[0], 'LAW', 'BA', ...$double(array_slice($s, 2))];
        }
        $writer = new Writer;
        $writer->openToFile("{$this->folder}/{$file}");
        $writer->getCurrentSheet()->setName('Att');
        foreach ($rows as $row) {
            $writer->addRow(Row::fromValues($row));
        }
        $writer->close();
    }

    private function importFolder(array $options = []): string
    {
        $report = "{$this->folder}/report.csv";
        $this->artisan('attendance:import-sheets', ['folder' => $this->folder, '--report' => $report, ...$options])->assertSuccessful();

        return file_get_contents($report);
    }

    public function test_it_makes_the_class_and_follows_the_student_list(): void
    {
        $this->sheet('Mr. PICH BUNROEUN', ['2026-11-02', '2926-11-16', null, '2026-12-02'], [
            ['30001', 'SOK DARA', 'P', 'P', 'U', 'P'],
            ['30002', 'CHAN VANNA', 'E', 'P', 'P', 'P'],   // Unpaid: imported
            ['30327', 'PHA SOPHEAK', 'P', 'U', 'P', 'P'],  // the ID is LONG MONY's: meant is 0030372
            ['39999', 'NOBODY HERE', 'P', 'P', 'P', 'P'],  // refused
        ]);

        $this->importFolder(['--dry-run' => true]);
        $this->assertSame(0, AttendanceClass::count());
        $this->assertSame(0, AttendanceRecord::count());

        $report = $this->importFolder();
        $class = AttendanceClass::sole();
        $this->assertSame([1], $class->weekdays);
        $this->assertSame('100392', $class->lecturer->code);
        $days = AttendanceSession::query()->orderBy('date')->get()->unique('date');
        // The wrong year is put right, the missing date is the next Monday (23 November is the
        // Water Festival), and the Wednesday is a make-up day.
        $this->assertSame(['2026-11-02', '2026-11-16', '2026-11-30', '2026-12-02'], $days->map(fn ($s) => substr($s->date, 0, 10))->values()->all());
        $this->assertSame('makeup', $days->last()->kind);
        $this->assertSame("Imported from lecturer's sheet", $days->last()->kind_note);

        $count = fn (string $code) => AttendanceRecord::query()->whereRelation('student', 'student_code', $code)->count();
        $this->assertSame(8, $count('0030001'));
        $this->assertSame(8, $count('0030002'));
        $this->assertSame(8, $count('0030372'));
        $this->assertSame(0, $count('0030327'));
        $this->assertStringContainsString('the ID is 0030372', $report);
        $this->assertStringContainsString('NOBODY HERE: not in the student list', $report);

        // Again: nothing twice, and a mark changed in the system stays.
        $record = AttendanceRecord::query()->whereRelation('student', 'student_code', '0030001')->firstOrFail();
        DB::table('attendance_records')->where('id', $record->id)->update(['status' => 'late']);
        $this->importFolder();
        $this->assertSame(1, AttendanceClass::count());
        $this->assertSame(24, AttendanceRecord::count());
        $this->assertSame('late', $record->fresh()->status);
    }

    public function test_a_lecturer_who_is_not_in_the_system_is_refused(): void
    {
        $this->sheet('Mr. KIM RITHY', ['2026-11-02'], [['30001', 'SOK DARA', 'P']]);
        $this->assertStringContainsString('""KIM RITHY"" is not in the system', $this->importFolder());
        $this->assertSame(0, AttendanceClass::count());
        $this->assertFalse(Lecturer::where('name_en', 'like', '%RITHY%')->exists());
    }

    public function test_a_lecturer_typed_in_twice_is_the_one_with_the_staff_id(): void
    {
        Lecturer::create(['name_en' => 'PICH BUNROEUN']);
        $this->sheet('Mr. PICH BUN ROEUN', ['2026-11-02'], [['30001', 'SOK DARA', 'P']]);
        $this->sheet('Mr. PICH BUNROEUN', ['2026-11-02'], [['30001', 'SOK DARA', 'P']], '2-Monday.xlsx');
        $this->importFolder();
        // Both files are the same class of the same lecturer.
        $this->assertSame('100392', AttendanceClass::sole()->lecturer->code);
    }

    public function test_a_confirmed_other_spelling_is_the_same_lecturer(): void
    {
        Lecturer::create(['code' => '100154', 'name_en' => 'JAY AR BUENAVENTURA GALANG']);
        $this->sheet('Mr. GALANG JAY-AR', ['2026-11-02'], [['30001', 'SOK DARA', 'P']]);
        $this->importFolder();
        $this->assertSame('100154', AttendanceClass::sole()->lecturer->code);
    }

    public function test_days_that_did_not_happen_yet_or_are_unclear_are_left_out(): void
    {
        $this->sheet('Mr. PICH BUNROEUN', ['2026-11-02', '2027-01-04', null], [
            ['30001', 'SOK DARA', 'P', 'U', 'U'], ['30002', 'CHAN VANNA', 'P'], ['30372', 'PHA SOPHEAK', 'P'], ['30327', 'LONG MONY', 'P'],
        ]);
        $report = $this->importFolder();
        $this->assertSame(8, AttendanceRecord::count());
        $this->assertStringContainsString('has not come yet', $report);
    }

    public function test_the_office_uploads_the_raw_file_on_screen(): void
    {
        $this->sheet('Mr. PICH BUNROEUN', ['2026-11-02'], [['30001', 'SOK DARA', 'P'], ['30002', 'CHAN VANNA', 'U']]);
        $send = fn (bool $dryRun) => $this->post('/api/attendance/sheets/import', [
            'file' => new UploadedFile("{$this->folder}/1-Monday.xlsx", '1-Monday.xlsx', null, null, true), 'dry_run' => $dryRun ? 1 : 0,
        ], ['Accept' => 'application/json']);

        $this->actingAs(User::factory()->create()->fresh()); // no role
        $send(false)->assertForbidden();

        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin);
        $send(true)->assertOk()->assertJsonPath('status', 'ready')->assertJsonPath('new_class', true)->assertJsonPath('added', 4);
        $this->assertSame(0, AttendanceClass::count());
        $send(false)->assertOk()->assertJsonPath('added', 4);
        $this->assertSame(4, AttendanceRecord::count());

        AttendanceClass::query()->update(['disabled_at' => now()]);
        $send(false)->assertOk()->assertJsonPath('status', 'refused');
    }

    public function test_staff_import_only_at_their_own_campuses(): void
    {
        $this->sheet('Mr. PICH BUNROEUN', ['2026-11-02'], [['30001', 'SOK DARA', 'P']]);
        $staff = User::factory()->create();
        $staff->campuses()->attach(Campus::create(['code' => 'OTH', 'name_en' => 'Other'])->id);
        $report = app(LecturerSheetImporter::class)->import("{$this->folder}/1-Monday.xlsx", $staff->fresh(), false);
        $this->assertSame('refused', $report['status']);
        $this->assertSame(0, AttendanceClass::count());
    }
}
