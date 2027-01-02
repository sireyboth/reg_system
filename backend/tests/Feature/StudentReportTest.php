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
            // New total leaves out the two first registrations (one paid, one unpaid).
            'transferred' => 1, 're_enrolled' => 1, 'campus_move_in' => 0, 'new_total' => 2,
            'campus_move_out' => 0, 'deferred' => 0, 'dropout' => 1, 'graduated' => 0, 'left_total' => 1,
        ], $all['current']);
        // No month before November: its New and Drop-out figures are unknown, not "everyone is new".
        $this->assertSame(2, $all['previous']['not_unpaid']);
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

    public function test_the_dashboard_agrees_with_the_sheet_and_adds_movements_over_a_semester(): void
    {
        $this->student('active')->update(['gender' => 'F']);
        $leaver = $this->student('active');
        $leaver->update(['gender' => 'M']);
        $this->saveMonth('2026-11');

        $this->setStatus($leaver, 'graduated');
        $this->student('unpaid')->update(['gender' => 'F']);
        $this->saveMonth('2026-12');
        $this->student('transferred')->update(['gender' => 'M']);
        $this->saveMonth('2027-01');

        $url = '/api/reports/student-report/dashboard';
        $month = $this->actingAs($this->admin)->getJson("{$url}?month=2026-12")->assertOk()
            ->assertJsonPath('previous_label', 'Nov 2026')->json();
        $this->assertSame([2, 2], $month['current']['active']);
        $this->assertSame([1, 1], $month['current']['unpaid']);
        $this->assertSame([0, 0], $month['current']['new_total']); // a first registration is not New
        $this->assertSame([1, 0], $month['current']['left_total']);
        $this->assertSame([1, 0], $month['current']['status_graduated']);
        $this->assertNull($month['previous']['new_total']); // nothing is saved before November

        // Semester 1 (Oct-Mar): state from January, movements of December and January together.
        $semester = $this->actingAs($this->admin)->getJson("{$url}?period=semester")->assertOk()
            ->assertJsonPath('period_label', 'Semester 1 · 2026–2027')
            ->assertJsonPath('previous_label', null)->json();
        $this->assertSame([3, 2], $semester['current']['active']);
        $this->assertSame([1, 0], $semester['current']['new_total']);
        $this->assertSame([1, 0], $semester['current']['left_total']);
        $this->assertSame([3, 2], $semester['breakdowns']['campus'][0]['current']['active']);
        $this->assertSame([3, 2], $semester['campuses'][0]['batch'][0]['current']['active']);
    }

    public function test_the_dashboard_filters_by_campus_and_needs_permission(): void
    {
        $other = Campus::create(['code' => 'BR', 'name_en' => 'Branch']);
        $this->student('active')->update(['gender' => 'M']);
        $this->student('active', $other)->update(['gender' => 'M']);
        $this->saveMonth('2026-12');

        $url = '/api/reports/student-report/dashboard';
        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson($url)->assertForbidden();
        $this->actingAs($this->admin)->getJson("{$url}?campus_id={$other->id}")->assertOk()
            ->assertJsonPath('current.active', [1, 0]);
        $this->actingAs($this->admin)->getJson("{$url}?period=day")->assertUnprocessable();
    }
}
