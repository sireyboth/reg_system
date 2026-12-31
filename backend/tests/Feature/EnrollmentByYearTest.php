<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class EnrollmentByYearTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    public function test_it_counts_each_semester_and_year_with_female_students(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $campus = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $new = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        $old = Batch::create(['code' => 'B20', 'name_en' => 'B20']);

        $student = function (Batch $batch, string $gender, array $statuses) use ($campus, $bachelor) {
            $s = Student::factory()->create([
                'campus_id' => $campus->id, 'batch_id' => $batch->id, 'degree_type_id' => $bachelor, 'gender' => $gender,
                'current_year_level' => 1, 'current_semester' => count($statuses),
            ]);
            foreach ($statuses as $i => $status) {
                $s->termRecords()->create(['year_level' => 1, 'semester' => $i + 1, 'status' => $status]);
            }
        };
        $student($new, 'F', ['active', 'active']);
        $student($new, 'M', ['active', 'dropout']);
        $student($new, 'M', ['retake_subject']); // optional: never counted
        $student($old, 'M', ['active']);

        $all = $this->actingAs($admin)->getJson('/api/reports/enrollment-by-year')->assertOk()->json('sections.0');

        $this->assertSame([2, 1], $all['now']['total']);
        $batches = collect($all['batches'])->keyBy('label');
        $this->assertSame([2, 1, 0, 0], $batches['B24']['terms'][0]);
        $this->assertSame([1, 1, 1, 0], $batches['B24']['terms'][1]);
        $this->assertNull($batches['B24']['terms'][2]);
        $this->assertFalse($batches['B24']['older']);
        $this->assertTrue($batches['B20']['older']);
    }

    public function test_it_needs_the_report_permission(): void
    {
        $this->getJson('/api/reports/enrollment-by-year')->assertUnauthorized();
    }
}
