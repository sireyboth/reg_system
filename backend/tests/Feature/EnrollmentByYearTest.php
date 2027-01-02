<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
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

    public function test_the_other_reports_count_female_students_with_the_same_rules(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $campus = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        foreach ([['F', 'active'], ['F', 'dropout'], ['M', 'unpaid']] as [$gender, $status]) {
            Student::factory()->create([
                'campus_id' => $campus->id, 'batch_id' => $batch->id, 'degree_type_id' => $bachelor, 'gender' => $gender,
                'current_year_level' => 1, 'current_semester' => 1,
            ])->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);
        }
        $this->actingAs($admin)->postJson('/api/monthly-report/snapshots', ['month' => now()->format('Y-m')])->assertCreated();

        $month = $this->getJson('/api/monthly-report')->assertOk()->json('months.0');
        $this->assertSame([2, 1, 1], [$month['values']['active'], $month['female']['active'], $month['female']['drop']]);

        $report = $this->getJson('/api/reports/students-by-class')->assertOk();
        // The printed sheet's room summary shows the study year of each batch.
        $report->assertJsonPath("batch_years.{$batch->id}", 1);
        $classes = collect($report->json('cells'));
        $this->assertSame([2, 1], [$classes->sum('active'), $classes->sum('female_active')]);

        $table = $this->getJson('/api/reports/monthly-statistics')->assertOk()->json('tables.status');
        // Start, Drop, Current, Paid, Unpaid
        $this->assertSame([3, 1, 2, 1, 1], $table['total']);
        $this->assertSame([2, 1, 1, 1, 0], $table['female_total']);
    }

    public function test_monthly_statistics_work_with_no_female_student(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        Student::factory()->create(['gender' => 'M', 'current_year_level' => 1, 'current_semester' => 1])
            ->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => 'active']);

        $this->actingAs($admin)->getJson('/api/reports/monthly-statistics')->assertOk();
    }

    public function test_it_reports_each_major_per_campus_for_the_dean(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $main = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $other = Campus::create(['code' => 'TWO', 'name_en' => 'Two']);
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        $faculty = Faculty::create(['code' => 'FAC', 'name_en' => 'Faculty A']);
        $major = Major::create(['code' => 'MJ', 'name_en' => 'Major A', 'faculty_id' => $faculty->id]);
        foreach ([[$main, 'F', 'active'], [$main, 'M', 'dropout'], [$other, 'M', 'active']] as [$campus, $gender, $status]) {
            Student::factory()->create([
                'campus_id' => $campus->id, 'batch_id' => $batch->id, 'degree_type_id' => $bachelor, 'major_id' => $major->id,
                'gender' => $gender, 'current_year_level' => 1, 'current_semester' => 1,
            ])->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);
        }

        $report = $this->actingAs($admin)->getJson("/api/reports/enrollment-by-year?faculty_id={$faculty->id}")->assertOk()->json();
        $row = $report['sections'][0]['majors'][0];

        $this->assertSame([2, 1], $row['total']);
        $this->assertSame([1, 0], $row['dropped']);
        $this->assertSame([3, 1], $row['intake'][$batch->id]);
        $this->assertSame([[1, 1], [1, 0]], array_column($row['campuses'], 'total'));
        $this->assertSame([], $this->getJson('/api/reports/enrollment-by-year?faculty_id=999999')->json('sections.0.majors'));
        $this->get('/api/reports/faculty-report/export')->assertOk()->assertDownload();
    }

    public function test_it_needs_the_report_permission(): void
    {
        $this->getJson('/api/reports/enrollment-by-year')->assertUnauthorized();
    }

    public function test_the_printed_sheet_counts_each_study_year_and_the_current_semester(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $campus = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        // Studied Y1, dropped in its second semester; another is Unpaid in Y2.
        foreach ([['F', ['1-1' => 'active', '1-2' => 'dropout'], 1, 2], ['M', ['1-1' => 'active', '2-1' => 'unpaid'], 2, 1]] as [$gender, $terms, $year, $semester]) {
            $student = Student::factory()->create([
                'campus_id' => $campus->id, 'batch_id' => $batch->id, 'degree_type_id' => $bachelor, 'gender' => $gender,
                'current_year_level' => $year, 'current_semester' => $semester,
            ]);
            foreach ($terms as $term => $status) {
                [$y, $s] = explode('-', $term);
                $student->termRecords()->create(['year_level' => $y, 'semester' => $s, 'status' => $status]);
            }
        }

        $sheet = $this->actingAs($admin)->getJson('/api/reports/faculty-report/sheet')->assertOk()->json();

        $sum = fn (string $from, string $kind, int $year) => collect($sheet[$from])->where('kind', $kind)->where('year', $year)->sum('n');
        $this->assertSame([2, 1, 1], [$sum('history', 'active', 1), $sum('history', 'drop', 1), $sum('history', 'active', 2)]);
        $this->assertSame([1, 1, 1], [$sum('now', 'drop', 1), $sum('now', 'active', 2), $sum('now', 'unpaid', 2)]);
        $this->assertSame(0, $sum('now', 'active', 1));
        // Active then dropped in the same year is one student who started, not two.
        $this->assertSame(2, $sum('history', 'start', 1));

        // A saved month can be picked and compared with another.
        $this->postJson('/api/monthly-report/snapshots', ['month' => '2026-11'])->assertCreated();
        $this->postJson('/api/monthly-report/snapshots', ['month' => '2026-12'])->assertCreated();
        $months = $this->getJson('/api/reports/faculty-report/compare?month=2026-12&base=2026-11')->assertOk()->json();
        $this->assertSame(['2026-12', '2026-11'], [$months['month'], $months['base']]);
        $this->assertSame([1, 1], [
            collect($months['rows'])->where('month', '2026-11')->sum('active.0'),
            collect($months['rows'])->where('month', '2026-12')->sum('active.0'),
        ]);

        // The workbook opens with the registrar's layout.
        $file = $this->get('/api/reports/faculty-report/export')->assertOk()->baseResponse->getFile()->getPathname();
        $reader = new \OpenSpout\Reader\XLSX\Reader;
        $reader->open($file);
        $names = [];
        foreach ($reader->getSheetIterator() as $page) {
            $names[] = $page->getName();
        }
        $reader->close();
        $this->assertSame(['Current students', 'All campuses by batch'], array_slice($names, 0, 2));
    }
}
