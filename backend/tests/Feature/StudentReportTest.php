<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StudentReportTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $main;

    private Batch $batch;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->main = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $this->batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
    }

    private function student(string $status, ?Campus $campus = null): Student
    {
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $student = Student::factory()->create([
            'campus_id' => ($campus ?? $this->main)->id, 'degree_type_id' => $bachelor, 'batch_id' => $this->batch->id,
        ]);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);

        return $student;
    }

    private function setStatus(Student $student, string $status): void
    {
        $student->termRecords()->update(['status' => $status]);
    }

    private function saveMonth(string $month): void
    {
        $this->actingAs($this->admin)->postJson('/api/monthly-report/snapshots', ['month' => $month])->assertCreated();
    }

    public function test_new_and_drop_out_rows_count_actual_students_against_the_month_before(): void
    {
        $this->student('active');
        $leaver = $this->student('active');
        $returner = $this->student('dropout');
        $this->saveMonth('2026-11');

        $this->setStatus($leaver, 'dropout');
        $this->setStatus($returner, 're_enrolled');
        $this->student('active');
        $this->student('unpaid');
        $this->student('transferred');
        $this->student('dropout'); // imported already dropped: did not leave this month
        $this->student('add_subject');
        $this->saveMonth('2026-12');

        $report = $this->actingAs($this->admin)->getJson('/api/reports/student-report')->assertOk()
            ->assertJsonPath('month', '2026-12')
            ->assertJsonPath('previous_label', 'Nov 2026')
            ->json();

        $all = collect($report['sections'][0]['groups'])->firstWhere('label', 'All campuses');
        $this->assertSame([
            'active' => 5, 'not_unpaid' => 4, 'unpaid' => 1,
            'new_active' => 1, 'new_unpaid' => 1, 'transferred' => 1, 're_enrolled' => 1, 'campus_move_in' => 0, 'new_total' => 4,
            'campus_move_out' => 0, 'deferred' => 0, 'dropout' => 1, 'graduated' => 0, 'left_total' => 1,
        ], $all['current']);
        // No month before November: its New and Drop-out figures are unknown, not "everyone is new".
        $this->assertSame(2, $all['previous']['active']);
        $this->assertNull($all['previous']['new_total']);
        $this->assertNull($all['previous']['left_total']);
        $this->assertSame([1, 0, 0], collect($report['optional']['rows'])->firstWhere('label', 'Total')['values']);
    }

    public function test_it_is_empty_before_a_month_is_saved_and_the_export_says_so(): void
    {
        $this->actingAs($this->admin)->getJson('/api/reports/student-report')->assertOk()->assertJsonPath('month', null);
        $this->actingAs($this->admin)->getJson('/api/reports/student-report/export')->assertStatus(422);
    }

    public function test_the_excel_file_downloads(): void
    {
        $this->student('active');
        $this->saveMonth('2026-12');

        $this->actingAs($this->admin)->get('/api/reports/student-report/export')->assertOk()->assertDownload('student-report-2026-12.xlsx');
    }

    public function test_it_needs_the_monthly_report_permission(): void
    {
        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson('/api/reports/student-report')->assertForbidden();
    }
}
