<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Faculty;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class DashboardTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    public function test_status_cards_use_the_current_semester_status(): void
    {
        $student = function (string $status) {
            $s = Student::factory()->create(['current_year_level' => 1, 'current_semester' => 1]);
            $s->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);
        };
        array_map($student, ['active', 'unpaid', 'transferred', 'dropout', 'deferred']);

        $this->actingAs($this->admin)->getJson('/api/dashboard/students')->assertOk()
            ->assertJsonPath('totals.active', 3)
            ->assertJsonPath('totals.unpaid', 1)
            ->assertJsonPath('totals.transferred', 1)
            ->assertJsonPath('totals.dropped', 2);
    }

    public function test_dashboard_counts_registrations_and_follows_filters(): void
    {
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $cs = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $b23 = Batch::create(['code' => 'B23', 'name_en' => 'Batch 23']);
        $b24 = Batch::create(['code' => 'B24', 'name_en' => 'Batch 24']);
        $approved = LookupOption::where('type', 'account_approval')->where('code', 'approved')->value('id');

        $new = Student::factory()->count(3)->create([
            'batch_id' => $b24->id, 'major_id' => $cs->id, 'gender' => 'F', 'status' => 'new', 'registered_at' => now()->subDays(2),
        ]);
        Student::factory()->create([
            'batch_id' => $b23->id, 'major_id' => $cs->id, 'gender' => 'M', 'status' => 'old', 'registered_at' => now()->subYears(2),
            'account_approval_option_id' => $approved, 'account_approved_at' => '2026-11-15',
        ]);
        $new->first()->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => 'dropout']);
        $new->first()->scholarships()->create(['source' => 'school', 'discount' => '15%']);

        $this->actingAs($this->admin)->getJson('/api/dashboard/students')
            ->assertOk()
            ->assertJsonPath('totals.registrations', 4)
            ->assertJsonPath('totals.female', 3)
            ->assertJsonPath('totals.new_last_30', 3)
            ->assertJsonPath('totals.scholarship_students', 1)
            ->assertJsonPath('totals.dropped', 1)
            ->assertJsonPath('totals.active', 0)
            ->assertJsonPath('majors.0.total', 4)
            ->assertJsonCount(12, 'monthly')
            ->assertJsonCount(4, 'recent');

        $response = $this->actingAs($this->admin)->getJson("/api/dashboard/students?batch_id={$b24->id}")
            ->assertOk()
            ->assertJsonPath('totals.registrations', 3)
            ->assertJsonPath('totals.dropped', 1);

        $dropout = collect($response->json('term_status.items'))->firstWhere('code', 'dropout');
        $this->assertSame(1, $dropout['total']);
        $this->assertSame(1, collect($response->json('scholarships'))->firstWhere('code', 'school')['total']);
    }

    public function test_active_counts_active_move_in_re_enrolled_and_unpaid_per_group(): void
    {
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $cs = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $b25 = Batch::create(['code' => 'B25', 'name_en' => 'Batch 25']);

        foreach (['active', 'campus_move_in', 're_enrolled', 'unpaid', 'transferred', 'dropout', 'campus_move_out'] as $status) {
            Student::factory()->create(['batch_id' => $b25->id, 'major_id' => $cs->id, 'current_year_level' => 1, 'current_semester' => 1])
                ->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);
        }

        $groups = $this->actingAs($this->admin)->getJson('/api/dashboard/students')->assertOk()->json('active_groups');
        $this->assertSame(5, $groups['total'], 'Dropout and move-out are not ACTIVE; Transferred (in) is.');
        $this->assertSame(['active' => 1, 'campus_move_in' => 1, 're_enrolled' => 1, 'unpaid' => 1, 'transferred' => 1], $groups['totals']);
        $this->assertSame('B25', $groups['rows'][0]['batch']);

        // Major filter: another major has none of them.
        $other = Major::create(['code' => 'ACC', 'name_en' => 'Accounting', 'faculty_id' => $faculty->id]);
        $this->actingAs($this->admin)->getJson("/api/dashboard/students?major_id={$other->id}")
            ->assertOk()->assertJsonPath('active_groups.total', 0)->assertJsonPath('totals.registrations', 0);
        $this->actingAs($this->admin)->getJson("/api/dashboard/students?major_id={$cs->id}")
            ->assertOk()->assertJsonPath('active_groups.total', 5);

        // The Students list filter behind each row gives the same count.
        $this->actingAs($this->admin)->getJson("/api/students?term_status=active_group&batch_id={$b25->id}")
            ->assertOk()->assertJsonPath('meta.total', 5);
    }

    public function test_dashboard_needs_the_dashboard_permission(): void
    {
        $this->getJson('/api/dashboard/students')->assertUnauthorized();
        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson('/api/dashboard/students')->assertForbidden();
    }
}
