<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\LookupOption;
use App\Models\Student;
use App\Models\StudentSnapshot;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class MonthlyReportTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $main;

    private Campus $north;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->main = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $this->north = Campus::create(['code' => 'NTH', 'name_en' => 'North']);
    }

    private function student(Campus $campus, string $termStatus = 'active', array $attributes = []): Student
    {
        $bachelor = DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id;
        $student = Student::factory()->create(['campus_id' => $campus->id, 'degree_type_id' => $bachelor, ...$attributes]);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $termStatus]);

        return $student;
    }

    private function saveMonth(string $month): void
    {
        $this->actingAs($this->admin)->postJson('/api/monthly-report/snapshots', ['month' => $month])->assertCreated();
    }

    public function test_unpaid_is_the_unpaid_semester_status_not_a_blank_paid_from_acc(): void
    {
        $paid = LookupOption::where('type', 'paid_from_acc')->value('id');

        $this->student($this->main, 'active', ['paid_option_id' => $paid]);
        $this->student($this->main, 'active');  // PAID From ACC blank: still Active and not Unpaid
        $this->student($this->main, 'unpaid');  // Unpaid status: Active and Unpaid
        $this->saveMonth('2026-11');

        $this->actingAs($this->admin)->getJson('/api/monthly-report')->assertOk()
            ->assertJsonPath('months.0.values.total', 3)
            ->assertJsonPath('months.0.values.active', 3)
            ->assertJsonPath('months.0.values.paid', 2)
            ->assertJsonPath('months.0.values.unpaid', 1)
            ->assertJsonPath('months.0.values.other', 0);
    }

    public function test_transferred_status_means_transferred_in_and_is_active(): void
    {
        $this->student($this->main, 'active');
        $this->student($this->main, 'transferred');  // came from another school: studying here
        $this->student($this->main, 'dropout');
        $this->saveMonth('2026-11');

        $this->actingAs($this->admin)->getJson('/api/monthly-report')->assertOk()
            ->assertJsonPath('months.0.values.total', 3)
            ->assertJsonPath('months.0.values.active', 2)
            ->assertJsonPath('months.0.values.transfer', 1)
            ->assertJsonPath('months.0.values.paid', 2)
            ->assertJsonPath('months.0.values.drop', 1)
            ->assertJsonPath('months.0.values.other', 0);
    }

    public function test_saved_months_are_counted_and_compared(): void
    {
        $paid = LookupOption::where('type', 'paid_from_acc')->value('id');
        $absent = LookupOption::where('type', 'absent')->value('id');

        $leaving = $this->student($this->main, 'active', ['paid_option_id' => $paid]);
        $moving = $this->student($this->main, 'active');
        $this->student($this->north, 'dropout', ['absent_option_id' => $absent]);
        $this->saveMonth('2026-11');

        // December: one student left, one changed campus, two joined (one re-enrolled, one transferred in).
        $leaving->delete();
        $moving->update(['campus_id' => $this->north->id]);
        $moving->termRecords()->first()->update(['status' => 'campus_move_in']);
        $this->student($this->main, 're_enrolled', ['paid_option_id' => $paid]);
        $this->student($this->north, 'active')->transfer()->create(['from_school' => 'Other U']);
        $this->saveMonth('2026-12');

        $response = $this->actingAs($this->admin)->getJson('/api/monthly-report')->assertOk()
            ->assertJsonCount(2, 'months')
            ->assertJsonPath('months.0.month', '2026-11')
            ->assertJsonPath('months.0.values.total', 3)
            ->assertJsonPath('months.0.values.active', 2)
            // A blank "PAID From ACC" ($moving) is still a paid Active student: only the Unpaid status is unpaid.
            ->assertJsonPath('months.0.values.paid', 2)
            ->assertJsonPath('months.0.values.unpaid', 0)
            ->assertJsonPath('months.0.values.drop', 1)
            ->assertJsonPath('months.0.values.dropout', 1)
            ->assertJsonPath('months.0.values.absent', 1)
            ->assertJsonPath('months.0.change', null)
            ->assertJsonPath('months.1.values.total', 4)
            ->assertJsonPath('months.1.values.active', 3)
            ->assertJsonPath('months.1.values.re_enrolled', 1)
            ->assertJsonPath('months.1.values.campus_move_in', 1)
            ->assertJsonPath('months.1.values.transfer', 1)
            ->assertJsonPath('months.1.change.total', 1)
            ->assertJsonPath('months.1.change.active', 1)
            ->assertJsonPath('compare.base', '2026-11')
            ->assertJsonPath('compare.target', '2026-12')
            ->assertJsonPath('compare.movement.joined', 2)
            ->assertJsonPath('compare.movement.left', 1)
            ->assertJsonPath('compare.movement.changed_campus', 1)
            ->assertJsonPath('compare.movement.net', 1)
            ->assertJsonCount(4, 'compare.grid.shifts');

        // Batch × shift sheet: every registration is in exactly one cell of its month.
        $grid = collect($response->json('compare.grid.rows'));
        $this->assertSame(3, $grid->where('month', '2026-11')->sum('values.total'));
        $this->assertSame(4, $grid->where('month', '2026-12')->sum('values.total'));

        $north = collect($response->json('campuses'))->firstWhere('id', $this->north->id);
        $this->assertSame(1, $north['months']['2026-11']['total']);
        $this->assertSame(3, $north['months']['2026-12']['total']);

        // Filtered to one campus.
        $this->actingAs($this->admin)->getJson("/api/monthly-report?campus_id={$this->main->id}")->assertOk()
            ->assertJsonPath('months.0.values.total', 2)
            ->assertJsonPath('months.1.values.total', 1);
    }

    public function test_statistics_count_only_current_and_drop_students_in_a_batch(): void
    {
        $b24 = Batch::create(['code' => 'B24', 'name_en' => 'Batch 24'])->id;
        $extra = ['batch_id' => $b24, 'current_year_level' => 1, 'current_semester' => 1];

        $this->student($this->main, 'active', $extra);
        $this->student($this->main, 'dropout', $extra);
        // Older-batch students registered again under B24 to add or retake a subject: not part of B24.
        $this->student($this->main, 'add_subject', $extra);
        $this->student($this->main, 'retake_subject', $extra);
        $this->student($this->main, 'retake_subject', $extra);
        $this->student($this->main, 'other', $extra);

        $tables = $this->actingAs($this->admin)->getJson('/api/reports/monthly-statistics?month=2026-12')->assertOk()->json('tables');

        // All, Out, In, Current, % Active, % Drop
        $this->assertSame([2, 1, 0, 1, '50%', '50%'], $tables['statistics']['rows'][0]['values']);
        // Start, Drop, Current, Paid, Unpaid
        $this->assertSame([2, 1, 1, 1, 0], $tables['status']['rows'][0]['values']);

        $other = $tables['other_status'];
        $this->assertSame(['Add Subject', 'Retake Subject', 'Other', 'Total'], $other['columns']);
        $this->assertSame([1, 2, 1, 4], $other['rows'][0]['values']);
    }

    public function test_figures_come_in_an_active_group_and_a_drop_out_group(): void
    {
        $metrics = collect($this->actingAs($this->admin)->getJson('/api/monthly-report')->assertOk()->json('metrics'));
        $group = fn (string $g) => $metrics->where('group', $g)->map(fn ($m) => $m['key'].($m['part'] ? '' : '*'))->values()->all();

        $this->assertSame(['active*', 're_enrolled', 'transfer', 'unpaid', 'paid', 'campus_move_in'], $group('active'));
        $this->assertSame(['drop*', 'campus_move_out', 'dropout', 'deferred'], $group('drop'));
        $this->assertSame('Drop out (total)', $metrics->firstWhere('key', 'drop')['label']);
        $this->assertSame('Dropped out', $metrics->firstWhere('key', 'dropout')['label']);
    }

    public function test_saving_a_month_again_replaces_it(): void
    {
        $this->student($this->main);
        $this->saveMonth('2026-12');
        $this->student($this->main);
        $this->saveMonth('2026-12');

        $this->assertSame(1, StudentSnapshot::count());
        $this->assertSame(2, StudentSnapshot::first()->row_count);
    }

    public function test_campus_limited_users_see_only_their_campuses(): void
    {
        $this->student($this->main);
        $this->student($this->north);
        $this->saveMonth('2026-12');

        $limited = User::factory()->create(['is_active' => true]);
        $limited->roles()->attach($this->admin->roles->first()->id);
        $limited->campuses()->attach($this->north->id);

        $this->actingAs($limited)->getJson('/api/monthly-report')->assertOk()
            ->assertJsonPath('months.0.values.total', 1)
            ->assertJsonCount(1, 'campuses')
            ->assertJsonCount(1, 'filters.campuses');
    }

    public function test_months_can_be_deleted_and_exported(): void
    {
        $this->student($this->main);
        $this->saveMonth('2026-11');
        $this->saveMonth('2026-12');

        $this->actingAs($this->admin)->get('/api/monthly-report/export')->assertOk()->assertDownload();

        $this->actingAs($this->admin)->deleteJson('/api/monthly-report/snapshots/2026-11')->assertNoContent();
        $this->assertSame(['2026-12'], StudentSnapshot::pluck('month')->all());
    }

    public function test_report_needs_permission(): void
    {
        $this->getJson('/api/monthly-report')->assertUnauthorized();
        $user = User::factory()->create(['is_active' => true]);
        $this->actingAs($user)->getJson('/api/monthly-report')->assertForbidden();
        $this->actingAs($user)->postJson('/api/monthly-report/snapshots', ['month' => '2026-12'])->assertForbidden();
    }
    public function test_detail_report_splits_majors_by_degree_and_shift(): void
    {
        $this->student($this->main, 'active');
        $this->student($this->main, 'dropout');
        $this->student($this->north, 'active');
        $this->saveMonth('2026-12');

        $response = $this->actingAs($this->admin)->getJson("/api/monthly-report/detail?month=2026-12&campus_id={$this->main->id}")->assertOk()
            ->assertJsonPath('month', '2026-12')
            ->assertJsonCount(1, 'months');

        $cells = collect($response->json('cells'));
        $this->assertSame(2, $cells->sum('values.total'));
        $this->assertSame(1, $cells->sum('values.dropout'));
        $this->assertSame(2, collect($response->json('batch_cells'))->sum('values.total'));
        $this->assertNotEmpty($response->json('majors'));
    }

    public function test_chart_colours_are_saved_and_replaced(): void
    {
        $this->actingAs($this->admin)->putJson('/api/monthly-report/colors', ['colors' => [
            ['subject_type' => 'major', 'subject_id' => 1, 'shift_id' => 2, 'color' => '#AA0000'],
            ['subject_type' => 'faculty', 'subject_id' => 1, 'color' => '#00aa00'],
        ]])->assertOk()->assertJsonCount(2, 'colors');

        $this->actingAs($this->admin)->putJson('/api/monthly-report/colors', ['colors' => [
            ['subject_type' => 'shift', 'subject_id' => 1, 'color' => '#0000aa'],
        ]])->assertOk()->assertJsonCount(1, 'colors')->assertJsonPath('colors.0.color', '#0000aa');

        $this->actingAs($this->admin)->putJson('/api/monthly-report/colors', ['colors' => [
            ['subject_type' => 'shift', 'subject_id' => 1, 'color' => 'red'],
        ]])->assertUnprocessable();
    }

    public function test_only_bachelor_and_associate_are_counted_and_drop_adds_up(): void
    {
        $master = DegreeType::firstOrCreate(['code' => 'MAST'], ['name_en' => 'Master'])->id;
        $this->student($this->main, 'active', ['degree_type_id' => $master]);
        $this->student($this->main, 'active');
        $this->student($this->main, 'deferred');
        $this->student($this->main, 'campus_move_out');
        $this->student($this->main, 'dropout');
        $this->saveMonth('2026-12');

        $this->actingAs($this->admin)->getJson('/api/monthly-report')->assertOk()
            ->assertJsonPath('months.0.values.total', 4)
            ->assertJsonPath('months.0.values.other', 0)
            ->assertJsonPath('months.0.excluded.0.label', 'Master')
            ->assertJsonPath('months.0.excluded.0.total', 1)
            ->assertJsonPath('months.0.values.active', 1)
            ->assertJsonPath('months.0.values.drop', 3)
            ->assertJsonPath('months.0.values.deferred', 1)
            ->assertJsonPath('months.0.values.campus_move_out', 1);
    }

    public function test_detail_report_filters_by_year_and_semester(): void
    {
        $this->student($this->main, 'active'); // Y1S1 (see student())
        $y2 = $this->student($this->main, 'active');
        $y2->termRecords()->create(['year_level' => 2, 'semester' => 2, 'status' => 'dropout']);
        $this->saveMonth('2026-12');

        $response = $this->actingAs($this->admin)->getJson('/api/monthly-report/detail?year_level=2&semester=2')->assertOk();
        $this->assertSame(1, collect($response->json('cells'))->sum('values.total'));
        $this->assertSame(1, collect($response->json('cells'))->sum('values.drop'));

        // The semester overview always lists every semester.
        $terms = collect($response->json('term_cells'));
        $this->assertSame(1, $terms->where('year_level', 1)->where('semester', 1)->sum('values.active'));
        $this->assertSame(1, $terms->where('year_level', 2)->where('semester', 2)->sum('values.drop'));
    }

    public function test_trends_give_figures_per_study_year_and_registrations_per_day(): void
    {
        $this->student($this->main, 'active', ['registered_at' => '2026-12-03']);
        $this->student($this->main, 'active', ['registered_at' => '2026-12-03']);
        $y2 = $this->student($this->main, 'active', ['registered_at' => '2026-11-20']);
        $y2->termRecords()->create(['year_level' => 2, 'semester' => 1, 'status' => 'active']);
        $this->saveMonth('2026-12');

        $response = $this->actingAs($this->admin)->getJson('/api/monthly-report/trends?day_month=2026-12')->assertOk()
            ->assertJsonPath('snapshots.0.values.active', 3)
            ->assertJsonPath('snapshots.0.by_year_level.1.active', 2)
            ->assertJsonPath('snapshots.0.by_year_level.2.active', 1)
            ->assertJsonPath('registrations.days.2', 2)
            ->assertJsonCount(31, 'registrations.days')
            ->assertJsonPath('registrations.previous_days.19', 1)
            ->assertJsonCount(3, 'registrations.years');

        $this->assertSame(2, $response->json('registrations.years.2.months.11'));
        $this->assertSame(1, $response->json('registrations.years.2.months.10'));
    }
}
