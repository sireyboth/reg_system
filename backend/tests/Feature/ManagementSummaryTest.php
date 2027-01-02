<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class ManagementSummaryTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    public function test_it_counts_the_movements_drops_and_percentages_of_a_saved_month(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $campus = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $student = function (string $status) use ($campus, $batch, $bachelor): Student {
            $s = Student::factory()->create([
                'campus_id' => $campus->id, 'batch_id' => $batch->id, 'degree_type_id' => $bachelor,
                'current_year_level' => 1, 'current_semester' => 1,
            ]);
            $s->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);

            return $s;
        };
        $save = fn (string $month) => $this->actingAs($admin)->postJson('/api/monthly-report/snapshots', ['month' => $month])->assertCreated();

        // A batch with nobody studying: left off, although it has a record.
        $old = Batch::create(['code' => 'B20', 'name_en' => 'B20']);
        $student('retake_subject')->update(['batch_id' => $old->id]);
        $leaver = $student('active');
        $student('active');
        $save('2026-11');
        $leaver->termRecords()->update(['status' => 'dropout']);
        $student('transferred');
        $student('unpaid'); // a first registration: Current, not New
        $save('2026-12');

        $data = $this->actingAs($admin)->getJson('/api/reports/management-summary')->assertOk()
            ->assertJsonPath('month', '2026-12')->assertJsonPath('previous_label', 'Nov 2026')->json();

        // One sheet for the campus with students, then all campuses together.
        $this->assertSame(['Main', 'All campuses'], array_column($data['sheets'], 'campus_label'));
        $this->assertSame([3, 2, 1, 1, 1], array_column($data['sheets'][1]['headline'], 'current'));
        $this->assertNull($data['sheets'][0]['tables']['campuses']);
        $this->assertCount(1, $this->getJson("/api/reports/management-summary?campus_id={$campus->id}")->assertOk()->json('sheets'));
        $rows = fn (string $table) => collect($data['sheets'][0]['tables'][$table]['rows'])->keyBy(fn ($r) => $r['cells'][0]);
        $total = fn (string $table, string $row) => collect($rows($table)[$row]['cells'])->last();
        $this->assertSame(1, $total('movement_year', 'New'));
        $this->assertSame(1, $total('movement_shift', 'New drop'));
        $this->assertSame(3, $total('current', 'Total'));
        $this->assertSame(1, $total('dropped_status', 'Total'));
        $this->assertSame(['B24', 'Total'], $rows('statistics')->keys()->all());
        // All, Out, In, Current, % Active, % Drop
        $this->assertSame(['B24', 4, 1, 1, 3, '75%', '25%'], $rows('statistics')['B24']['cells']);

        $this->actingAs($admin)->get('/api/reports/management-summary/export')->assertOk()->assertDownload('summary-report-2026-12.xlsx');
        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson('/api/reports/management-summary')->assertForbidden();
    }
}
