<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Province;
use App\Models\Student;
use App\Models\User;
use App\Services\Reports\SegmentationReport;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class SegmentationReportTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    public function test_it_counts_one_batch_by_province_and_high_school_for_each_campus(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        Province::firstOrCreate(['name_en' => 'Kandal'], ['name_kh' => 'កណ្ដាល']);
        Province::firstOrCreate(['name_en' => 'Mondulkiri'], ['name_kh' => 'មណ្ឌលគិរី']);
        $batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        $other = Batch::create(['code' => 'B23', 'name_en' => 'B23']);
        $main = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $second = Campus::create(['code' => 'TWO', 'name_en' => 'Two']);
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $student = function (Campus $campus, string $gender, ?string $born, ?string $school, Batch $of) use ($bachelor): void {
            $s = Student::factory()->create([
                'campus_id' => $campus->id, 'batch_id' => $of->id, 'degree_type_id' => $bachelor,
                'gender' => $gender, 'place_of_birth' => $born, 'place_of_birth_en' => null, 'place_of_birth_kh' => null,
            ]);
            if ($school !== null) {
                $s->previousEducation()->create(['high_school' => $school]);
            }
        };
        $student($main, 'F', 'Kandal', 'វិ.ឥន្ទ្រទេវី', $batch);
        $student($main, 'M', 'ខេត្ដកណ្ដាល', 'វិ ឥន្រ្ទទេវី', $batch); // same province and school, typed differently
        $student($main, 'M', null, null, $batch);
        $student($second, 'F', 'Mondolkiri', 'វិ.បាក់ទូក', $batch);
        $student($second, 'M', 'Turkmenistan', 'វិ.បាក់ទូក', $batch);
        $student($main, 'F', 'Kandal', 'វិ.បាក់ទូក', $other); // another batch: left out

        $data = $this->actingAs($admin)->getJson("/api/reports/segmentation?batches={$batch->id}")->assertOk()->json();

        $this->assertSame(['Main', 'Two', 'All campuses'], array_column($data['sheets'], 'campus_label'));
        [$first, , $all] = $data['sheets'];
        $this->assertSame([3, 1], [$first['total'], $first['female']]);
        $this->assertSame([5, 2], [$all['total'], $all['female']]);
        $provinces = collect($all['provinces'])->keyBy('label');
        $this->assertSame([2, 1], [$provinces['Kandal']['total'], $provinces['Kandal']['female']]);
        $this->assertSame(1, $provinces['Mondulkiri']['total']);
        $this->assertSame(1, $provinces['Other: Turkmenistan']['total']);
        $this->assertSame(1, $provinces['Not recorded']['total']);
        $this->assertSame(5, array_sum(array_column($all['provinces'], 'total')));
        // Only places somebody comes from.
        $this->assertNotContains(0, array_column($all['provinces'], 'total'));
        $this->assertSame(2, $first['school_count'] + 1);
        // The schools of each province's students, the biggest province first.
        $groups = collect($all['school_groups']);
        $this->assertSame('Kandal', $groups[0]['label']);
        $this->assertSame([2, 1], [$groups[0]['schools'][0]['total'], $groups[0]['schools'][0]['female']]);
        $this->assertSame('Not recorded', $groups->last()['label']);
        $this->assertSame(5, $groups->sum('total'));
        $this->assertSame(5, $groups->sum(fn ($g) => array_sum(array_column($g['schools'], 'total'))));

        $this->getJson("/api/reports/segmentation?batches={$batch->id}&campus_id={$second->id}")->assertOk()->assertJsonCount(1, 'sheets');
        $this->get("/api/reports/segmentation/export?batches={$batch->id}")->assertOk();

        // Both batches together, and only the sheet for all campuses.
        $both = $this->getJson('/api/reports/segmentation?batches=all&total_only=1')->assertOk()->assertJsonPath('batch_label', 'All batches')->json('sheets');
        $this->assertSame(['All campuses'], array_column($both, 'campus_label'));
        $this->assertSame(6, $both[0]['total']);
        $this->assertSame(['B24' => 5, 'B23' => 1], array_column($both[0]['batches'], 'total', 'label'));
        $this->getJson('/api/reports/segmentation?batches=1;2')->assertUnprocessable();

        // Grades in their order, scholarships biggest first, each with its batches.
        $mine = Student::where('batch_id', $batch->id)->orderBy('id')->get();
        $mine[0]->previousEducation->update(['grade' => 'B']);
        $mine[1]->previousEducation->update(['grade' => 'a']);
        foreach (['N12', 'n13', 'Chairman'] as $i => $type) {
            $mine[$i]->scholarships()->create(['source' => 'school', 'scholarship_type' => $type, 'discount' => '15%']);
        }
        $all = $this->getJson('/api/reports/segmentation?batches=all&total_only=1')->json('sheets.0');
        $this->assertSame(['Grade A', 'Grade B', 'Not recorded'], array_column($all['grades'], 'label'));
        $this->assertSame([1, 0], $all['grades'][0]['per_batch']);
        $this->assertSame(['Scholarship Exam (N1, N2, …)', 'Chairman', 'No scholarship recorded'], array_column($all['scholarship_types'], 'label'));
        $this->assertSame([2, 1, 3], array_column($all['scholarship_types'], 'total'));
        $this->assertSame(3, $all['scholarship_discounts'][0]['total']);
        $this->assertSame(['15%'], $all['scholarship_matrix']['columns']);
        $this->assertSame([3], $all['scholarship_matrix']['totals']);

        // The names the registrar counts under Chairman and Board.
        $mine[3]->scholarships()->create(['source' => 'school', 'scholarship_type' => 'H.E TE LAURENT', 'discount' => '100%']);
        $mine[4]->scholarships()->create(['source' => 'school', 'scholarship_type' => 'Suy Rocher', 'discount' => '250$']);
        $again = $this->getJson('/api/reports/segmentation?batches=all&total_only=1')->json('sheets.0');
        $types = collect($again['scholarship_types'])->pluck('total', 'label');
        $this->assertSame([2, 1], [$types['Chairman'], $types['Board']]);
        $this->assertSame(['15%', '100%', '$ amount'], $again['scholarship_matrix']['columns']);

        // 15% however it was typed is one group; a fraction in the type box is a discount, not a type.
        foreach (['0.15', '15$', '15%%', '15% (680$)'] as $i => $typed) {
            $mine[$i + 1]->scholarships()->create(['source' => 'school', 'discount' => $typed]);
        }
        $mine[0]->scholarships()->create(['source' => 'school', 'scholarship_type' => '0.15']);
        $last = $this->getJson('/api/reports/segmentation?batches=all&total_only=1')->json('sheets.0');
        $this->assertSame(['15%', '100%', '$ amount'], $last['scholarship_matrix']['columns']);
        $this->assertSame(5, collect($last['scholarship_discounts'])->firstWhere('label', '15%')['total']);
        $this->assertNotContains('0.15', array_column($last['scholarship_types'], 'label'));
    }

    public function test_one_high_school_typed_several_ways_has_one_key(): void
    {
        $key = fn (string $name) => SegmentationReport::schoolKey($name);

        $this->assertSame($key('វិ.ហ៊ុនសែនបុរី១០០ខ្នង'), $key('វិ ហសបុរី100ខ្នង'));
        $this->assertSame($key('ហ៊ុនសែនភ្នំពេញថ្មី'), $key('វិ.សម្ដេចតេជោហ៊ុនសែនភ្នំពេញថ្មី'));
        $this->assertSame($key('វិ.វិចិត្រសិល្បៈ'), $key('វិចិត្រសិល្បៈ'));
        $this->assertSame($key('វិ.សាលាប៊ែលធីអន្តរជាតិ'), $key('ប៊ែលធីអន្តរជាតិ'));
        $this->assertNotSame($key('វិ.ហ៊ុនសែនសួង'), $key('វិ.ហ៊ុនសែនស្គន់'));
    }

    public function test_it_needs_a_signed_in_user(): void
    {
        $this->getJson('/api/reports/segmentation')->assertUnauthorized();
    }
}
