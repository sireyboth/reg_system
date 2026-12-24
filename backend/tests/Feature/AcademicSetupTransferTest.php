<?php

namespace Tests\Feature;

use App\Models\AcademicYear;
use App\Models\ClassGroup;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\User;
use App\Services\Setup\AcademicSetupTransfer;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

class AcademicSetupTransferTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private function strip(array $export): array
    {
        unset($export['exported_at']);

        return $export;
    }

    public function test_committed_json_loads_completely(): void
    {
        $this->artisan('setup:import')->assertSuccessful();

        $file = json_decode(file_get_contents(AcademicSetupTransfer::defaultPath()), true);
        $export = (new AcademicSetupTransfer)->export();
        foreach (['faculties', 'majors', 'batches', 'intakes', 'academic_years', 'class_groups', 'campuses'] as $key) {
            $this->assertSame($file[$key], $export[$key], "List {$key} differs after import.");
        }
    }

    public function test_export_then_import_into_an_empty_database_restores_every_list(): void
    {
        $faculty = Faculty::create(['name_en' => 'Test Faculty']);
        $major = Major::create(['name_en' => 'Test Major', 'faculty_id' => $faculty->id]);
        ClassGroup::create(['code' => 'TG', 'name_en' => 'Test Group', 'major_id' => $major->id,
            'shift_id' => Shift::where('code', 'EVE')->value('id'), 'year_level' => 2]);

        $export = (new AcademicSetupTransfer)->export();

        foreach (['class_groups', 'majors', 'faculties', 'batches', 'intakes', 'shifts', 'campuses', 'degree_types', 'academic_years', 'lookup_options'] as $table) {
            DB::table($table)->delete();
        }

        (new AcademicSetupTransfer)->import($export);

        $this->assertSame($this->strip($export), $this->strip((new AcademicSetupTransfer)->export()));
        $group = ClassGroup::where('code', 'TG')->firstOrFail();
        $this->assertSame('Test Major', $group->major->name_en);
        $this->assertSame('Test Faculty', $group->major->faculty->name_en);
        $this->assertSame('EVE', $group->shift->code);
    }

    public function test_import_keeps_local_edits_unless_overwrite(): void
    {
        $export = (new AcademicSetupTransfer)->export();
        Shift::where('code', 'MOR')->update(['name_en' => 'Morning (edited)']);

        (new AcademicSetupTransfer)->import($export);
        $this->assertSame('Morning (edited)', Shift::where('code', 'MOR')->value('name_en'));

        (new AcademicSetupTransfer)->import($export, overwrite: true);
        $this->assertSame('Morning', Shift::where('code', 'MOR')->value('name_en'));
    }

    public function test_export_endpoint_downloads_everything(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();

        $response = $this->actingAs($admin)->get('/api/setup-export')->assertOk();
        $this->assertStringContainsString('attachment; filename="academic-setup-', $response->headers->get('Content-Disposition'));
        $data = json_decode($response->getContent(), true);
        foreach (['faculties', 'majors', 'batches', 'intakes', 'academic_years', 'class_groups', 'degree_types', 'shifts', 'campuses', 'options'] as $key) {
            $this->assertArrayHasKey($key, $data);
        }
        $this->assertArrayHasKey('paid_from_acc', $data['options']);

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->get('/api/setup-export')->assertForbidden();
    }

    private function admin(): User
    {
        return User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function upload(string $contents, string $name): UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'test');
        file_put_contents($path, $contents);

        return new UploadedFile($path, $name, null, null, true);
    }

    public function test_excel_export_then_import_into_an_empty_database_restores_every_list(): void
    {
        $faculty = Faculty::create(['name_en' => 'Test Faculty', 'name_kh' => 'មហាវិទ្យាល័យ']);
        $major = Major::create(['name_en' => 'Test Major', 'faculty_id' => $faculty->id]);
        ClassGroup::create(['code' => 'TG', 'name_en' => 'Test Group', 'major_id' => $major->id,
            'shift_id' => Shift::where('code', 'EVE')->value('id'), 'year_level' => 2]);
        $before = $this->strip((new AcademicSetupTransfer)->export());

        $xlsx = $this->actingAs($this->admin())->get('/api/setup-export?format=xlsx')->assertOk();
        $this->assertSame(['Khmer OS Siemreap'], $this->fontsInXlsx($xlsx->baseResponse->getFile()->getPathname()));
        $file = $this->upload(file_get_contents($xlsx->baseResponse->getFile()->getPathname()), 'setup.xlsx');

        foreach (['class_groups', 'majors', 'faculties', 'batches', 'intakes', 'shifts', 'campuses', 'degree_types', 'academic_years', 'lookup_options'] as $table) {
            DB::table($table)->delete();
        }

        // Dry run: a report, nothing saved.
        $this->post('/api/setup-import', ['file' => $file, 'dry_run' => 1])
            ->assertOk()->assertJsonPath('fatal', null)->assertJsonPath('dry_run', true);
        $this->assertSame(0, Faculty::count());

        $this->post('/api/setup-import', ['file' => $file, 'dry_run' => 0])->assertOk()->assertJsonPath('problems', []);

        $this->assertSame($before, $this->strip((new AcademicSetupTransfer)->export()));
        $this->assertSame('មហាវិទ្យាល័យ', Faculty::where('name_en', 'Test Faculty')->value('name_kh'));
    }

    public function test_csv_import_loads_one_list_and_reports_problems(): void
    {
        Faculty::create(['code' => 'FIT', 'name_en' => 'Information Technology']);
        $csv = "Code,English name,Khmer name,Faculty,Active\n"
            .",Software Engineering,,FIT,Yes\n"
            .",Networking,,Information Technology,no\n"
            .",Orphan Major,,Nowhere,Yes\n"
            .",,,FIT,Yes\n";

        $response = $this->actingAs($this->admin())->post('/api/setup-import', [
            'file' => $this->upload($csv, 'majors.csv'), 'dry_run' => 0, 'list' => 'majors',
        ])->assertOk();

        $this->assertTrue(Major::where('name_en', 'Software Engineering')->value('is_active'));
        $this->assertFalse(Major::where('name_en', 'Networking')->value('is_active'));
        $this->assertFalse(Major::where('name_en', 'Orphan Major')->exists());
        $messages = collect($response->json('problems'))->pluck('message')->implode(' | ');
        $this->assertStringContainsString('Faculty "Nowhere" not found', $messages);
        $this->assertStringContainsString('English name is empty', $messages);
    }

    public function test_academic_years_import_years_and_older_files_with_dates(): void
    {
        $import = fn (string $csv) => $this->actingAs($this->admin())->post('/api/setup-import', [
            'file' => $this->upload($csv, 'years.csv'), 'dry_run' => 0, 'list' => 'academic-years',
        ])->assertOk()->assertJsonPath('problems', []);

        $import("Code,English name,Start year,End year\nA,2030-2031,2030,2031\n");
        $import("Code,English name,Start date,End date\nB,2031-2032,2031-10-01,2032-09-30\n");
        (new AcademicSetupTransfer)->import(['format' => 1, 'academic_years' => [
            ['code' => 'C', 'name_en' => '2032-2033', 'start_date' => '2032-10-01', 'end_date' => '2033-09-30', 'is_current' => false],
        ]]);

        $years = AcademicYear::whereIn('code', ['A', 'B', 'C'])->orderBy('code')->get()->map(fn ($y) => [$y->start_year, $y->end_year])->all();
        $this->assertSame([[2030, 2031], [2031, 2032], [2032, 2033]], $years);

        $row = collect((new AcademicSetupTransfer)->export()['academic_years'])->firstWhere('code', 'A');
        $this->assertSame(2030, $row['start_year']);
        $this->assertArrayNotHasKey('start_date', $row);
    }

    public function test_import_updates_existing_rows_only_when_asked(): void
    {
        $csv = "Code,English name\nMOR,Morning shift\n";

        $this->actingAs($this->admin())->post('/api/setup-import', ['file' => $this->upload($csv, 'shifts.csv'), 'dry_run' => 0, 'list' => 'shifts'])->assertOk();
        $this->assertSame('Morning', Shift::where('code', 'MOR')->value('name_en'));

        $this->post('/api/setup-import', ['file' => $this->upload($csv, 'shifts.csv'), 'dry_run' => 0, 'list' => 'shifts', 'overwrite' => 1])->assertOk();
        $this->assertSame('Morning shift', Shift::where('code', 'MOR')->value('name_en'));
    }

    public function test_csv_without_a_list_or_unknown_file_is_rejected(): void
    {
        $this->actingAs($this->admin())->post('/api/setup-import', ['file' => $this->upload("English name\nX\n", 'x.csv'), 'dry_run' => 1])
            ->assertStatus(422)->assertJsonPath('fatal', 'A CSV file holds one list: choose which list it is for.');

        $this->post('/api/setup-import', ['file' => $this->upload('{"nope":1}', 'x.json'), 'dry_run' => 1])
            ->assertStatus(422);

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->post('/api/setup-import', ['file' => $this->upload("English name\nX\n", 'x.csv'), 'dry_run' => 1, 'list' => 'shifts'])
            ->assertForbidden();
    }
}
