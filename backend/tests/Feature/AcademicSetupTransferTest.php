<?php

namespace Tests\Feature;

use App\Models\ClassGroup;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\User;
use App\Services\Setup\AcademicSetupTransfer;
use Illuminate\Foundation\Testing\RefreshDatabase;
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
}
