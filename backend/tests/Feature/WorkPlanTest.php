<?php

namespace Tests\Feature;

use App\Models\Awp\AwpActivity;
use App\Models\User;
use App\Services\Awp\WorkPlanImporter;
use App\Services\Awp\WorkPlanReminder;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class WorkPlanTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private function member(int $unit): User
    {
        $user = User::factory()->create(['is_active' => true]);
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->putJson("/api/awp/members/{$user->id}", ['unit' => $unit])->assertOk();

        return $user->fresh();
    }

    /** Headings to add activities under. */
    private function headings(string ...$numbers): void
    {
        foreach ($numbers as $wbs) {
            AwpActivity::create(['year' => 2027, 'unit' => (int) $wbs, 'wbs' => $wbs, 'name' => "Heading {$wbs}"]);
        }
    }

    private function row(array $data = []): array
    {
        return ['year' => 2027, 'unit' => 1, 'parent' => '1.1', 'name' => 'Weekday classes', 'status' => 'not_started', 'priority' => 'Medium', 'start_date' => '2027-01-01', 'duration_days' => 10, ...$data];
    }

    public function test_a_unit_edits_only_its_own_part_and_reads_everything(): void
    {
        $this->headings('1.1', '3.1');
        $one = $this->member(1);
        $three = $this->member(3);

        $id = $this->actingAs($one)->postJson('/api/awp/activities', $this->row())->assertCreated()->json('data.id');
        $this->actingAs($one)->postJson('/api/awp/activities', $this->row(['unit' => 3, 'parent' => '3.1']))->assertForbidden();

        $this->actingAs($three)->getJson('/api/awp/activities?year=2027')->assertOk()->assertJsonCount(3, 'data');
        $this->putJson("/api/awp/activities/{$id}", $this->row(['status' => 'done']))->assertForbidden();
        $this->deleteJson("/api/awp/activities/{$id}")->assertForbidden();

        // A member cannot move themselves to another unit.
        $this->putJson("/api/awp/members/{$three->id}", ['unit' => 1])->assertForbidden();
        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson('/api/awp/activities?year=2027')->assertForbidden();
    }

    public function test_numbers_are_given_by_the_system_and_headings_roll_up(): void
    {
        $one = $this->member(1);
        $this->actingAs($one)->postJson('/api/awp/activities', $this->row(['parent' => '3']))->assertStatus(422)->assertJsonValidationErrors('parent');
        $this->postJson('/api/awp/activities', ['year' => 2027, 'unit' => 1, 'parent' => '1', 'name' => 'B21'])->assertCreated()->assertJsonPath('data.wbs', '1.1');
        $this->postJson('/api/awp/activities', $this->row(['status' => 'done']))->assertCreated()->assertJsonPath('data.wbs', '1.1.1');
        $this->postJson('/api/awp/activities', $this->row(['name' => 'Make-up classes', 'start_date' => '2027-02-01', 'duration_days' => 5]))->assertCreated()->assertJsonPath('data.wbs', '1.1.2');
        // An activity needs its dates and priority.
        $this->postJson('/api/awp/activities', $this->row(['name' => 'No dates', 'start_date' => null, 'duration_days' => null, 'priority' => null]))
            ->assertStatus(422)->assertJsonValidationErrors(['start_date', 'duration_days', 'priority']);

        $heading = $this->getJson('/api/awp/activities?year=2027')->json('data.0');
        $this->assertSame([true, 50, '2027-01-01', '2027-02-06'], [$heading['heading'], $heading['percent'], $heading['start_date'], $heading['due_date']]);
        $this->getJson('/api/awp/summary?year=2027')->assertJsonPath('data.all.total', 2)->assertJsonPath('data.all.done', 1)->assertJsonPath('data.all.percent', 50);
        $this->deleteJson('/api/awp/activities/'.AwpActivity::where('wbs', '1.1')->value('id'))->assertStatus(422);
    }

    public function test_the_person_in_charge_is_warned_about_their_own_activities(): void
    {
        $this->headings('1.1');
        $one = $this->member(1);
        $colleague = $this->member(1);
        $outsider = $this->member(3);
        $today = CarbonImmutable::now('Asia/Phnom_Penh')->toDateString();

        $former = User::factory()->create(['is_active' => false]);
        $this->actingAs($one)->postJson('/api/awp/activities', $this->row(['person_user_id' => $former->id]))->assertStatus(422)->assertJsonValidationErrors('person_user_id');
        $this->postJson('/api/awp/activities', $this->row(['name' => 'Mine', 'priority' => 'High', 'start_date' => $today, 'person_user_id' => $colleague->id, 'person' => 'ignored']))->assertCreated();
        $this->assertSame($colleague->name, AwpActivity::where('name', 'Mine')->value('person'));

        $this->actingAs($colleague)->getJson('/api/awp/alerts')->assertJsonCount(1, 'data.mine')->assertJsonPath('data.mine.0.name', 'Mine');
        $this->actingAs($one)->getJson('/api/awp/alerts')->assertJsonCount(0, 'data.mine');
    }

    public function test_work_given_to_another_units_member_is_listed_apart_for_that_unit(): void
    {
        $this->headings('1.1');
        $one = $this->member(1);
        $three = $this->member(3);
        $id = $this->actingAs($one)->postJson('/api/awp/activities', $this->row(['person_user_id' => $three->id]))->assertCreated()->json('data.id');

        $this->getJson('/api/awp/activities?year=2027&unit=3')->assertOk()->assertJsonCount(0, 'data')->assertJsonPath('assigned.0.id', $id);
        $this->getJson('/api/awp/activities?year=2027&unit=1')->assertJsonCount(0, 'assigned');

        // Only the activity's own unit changes it, also from the table.
        $this->patchJson("/api/awp/activities/{$id}", ['status' => 'done'])->assertOk();
        $this->assertSame('done', AwpActivity::find($id)->status);
        $this->patchJson("/api/awp/activities/{$id}", ['priority' => 'Urgent'])->assertStatus(422);
        $this->patchJson("/api/awp/activities/{$id}", ['start_date' => '2027-03-01'])->assertOk();
        $this->patchJson("/api/awp/activities/{$id}", ['due_date' => '2027-03-11'])->assertOk();
        $this->assertSame([10, '2027-03-11'], [AwpActivity::find($id)->duration_days, AwpActivity::find($id)->due_date]);
        $this->patchJson("/api/awp/activities/{$id}", ['due_date' => '2027-02-01'])->assertStatus(422);
        $this->patchJson("/api/awp/activities/{$id}", ['duration_days' => 4])->assertOk();
        $this->assertSame('2027-03-05', AwpActivity::find($id)->due_date);
        $this->actingAs($three)->patchJson("/api/awp/activities/{$id}", ['status' => 'on_hold'])->assertForbidden();
    }

    public function test_a_repeated_activity_is_warned_about_before_it_is_saved(): void
    {
        $this->headings('1.1', '1.2', '3.1');
        $one = $this->member(1);
        $three = $this->member(3);
        $this->actingAs($one)->postJson('/api/awp/activities', $this->row())->assertCreated();

        $this->postJson('/api/awp/activities', $this->row(['name' => ' weekday   CLASSES ']))->assertStatus(409)->assertJsonPath('duplicates.0.wbs', '1.1.1');
        // Under another heading of the same unit it is normal; in another unit it is warned about.
        $this->postJson('/api/awp/activities', $this->row(['parent' => '1.2']))->assertCreated();
        $this->actingAs($three)->postJson('/api/awp/activities', $this->row(['unit' => 3, 'parent' => '3.1']))->assertStatus(409);
        $this->postJson('/api/awp/activities', $this->row(['unit' => 3, 'parent' => '3.1', 'allow_duplicate' => true]))->assertCreated();
    }

    public function test_the_sign_in_reminder_lists_only_a_members_own_unit(): void
    {
        $today = CarbonImmutable::now('Asia/Phnom_Penh');
        foreach ([1, 3] as $unit) {
            AwpActivity::create(['year' => 2027, 'unit' => $unit, 'wbs' => "{$unit}.1.1", 'name' => "Due {$unit}", 'start_date' => $today->toDateString(), 'duration_days' => 2]);
        }

        $this->actingAs($this->member(3))->getJson('/api/awp/alerts')->assertOk()->assertJsonCount(1, 'data.units')->assertJsonPath('data.units.0.unit', 3)->assertJsonPath('data.units.0.due_soon', 1);
        $this->actingAs(User::where('email', 'admin@example.com')->firstOrFail())->getJson('/api/awp/alerts')->assertJsonCount(2, 'data.units');
    }

    public function test_the_transfer_tab_joins_enrollment_after_its_own_headings(): void
    {
        $row = fn (int $unit, string $wbs, string $name) => ['unit' => $unit, 'wbs' => $wbs, 'name' => $name];
        $merged = app(WorkPlanImporter::class)->merge([
            $row(1, '1', 'UNIT'), $row(1, '1.7', 'B24'), $row(2, '2', 'TRANSFER'), $row(2, '2.1', 'Policy'), $row(2, '2.1.3', 'Meeting'), $row(2, '2.2', 'Transfer applications'),
        ]);

        $this->assertSame(['1', '1.7', '1.8', '1.8.3', '1.9'], array_column($merged, 'wbs'));
        $this->assertSame(['Transfer: Policy', 'Meeting', 'Transfer applications'], array_slice(array_column($merged, 'name'), 2));
        $this->assertSame([1, 1, 1, 1, 1], array_column($merged, 'unit'));
    }

    public function test_the_pop_up_calendar_has_start_and_due_days_with_the_focal_person(): void
    {
        $this->travelTo('2027-01-05 09:00');
        $this->headings('1.1');
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->putJson('/api/awp/focals/1', ['name' => 'Sok Dara'])->assertOk();
        $this->postJson('/api/awp/activities', $this->row(['start_date' => '2027-01-07', 'duration_days' => 3]))->assertCreated();
        $this->postJson('/api/awp/activities', $this->row(['name' => 'Finished', 'status' => 'done', 'start_date' => '2027-01-07']))->assertCreated();
        $this->postJson('/api/awp/activities', $this->row(['name' => 'Later', 'start_date' => '2027-03-01']))->assertCreated();

        $this->getJson('/api/awp/alerts')->assertOk()->assertJsonCount(2, 'data.calendar')
            ->assertJsonPath('data.calendar.0.date', '2027-01-07')->assertJsonPath('data.calendar.0.type', 'start')
            ->assertJsonPath('data.calendar.1.date', '2027-01-10')->assertJsonPath('data.calendar.1.type', 'due')
            ->assertJsonPath('data.calendar.0.focal', 'Sok Dara');
    }

    public function test_the_pop_up_lists_one_month_closest_date_first(): void
    {
        $this->travelTo('2027-03-15 09:00');
        $this->headings('1.1');
        $this->actingAs(User::where('email', 'admin@example.com')->firstOrFail());
        $add = fn (string $name, string $start, int $days, string $priority = 'Medium') => $this->postJson('/api/awp/activities',
            $this->row(['name' => $name, 'start_date' => $start, 'duration_days' => $days, 'priority' => $priority]))->assertCreated();
        $add('Next week', '2027-03-22', 1);
        $add('Tomorrow low', '2027-03-16', 1, 'Low');
        $add('Tomorrow high', '2027-03-16', 1, 'High');
        $add('Late', '2027-03-01', 9);
        $add('Long ago', '2027-01-01', 5);
        $add('Far ahead', '2027-06-01', 5);

        $notes = $this->getJson('/api/awp/alerts')->assertOk()->assertJsonPath('data.notes.older_overdue', 1)->json('data.notes.items');
        $this->assertSame(['Tomorrow high', 'Tomorrow low', 'Late', 'Next week'], array_column($notes, 'name'));
        $this->assertSame(['start', 'start', 'overdue', 'start'], array_column($notes, 'type'));
    }

    public function test_the_daily_alert_names_what_is_overdue_and_due_soon(): void
    {
        $base = ['year' => 2027, 'unit' => 1];
        AwpActivity::create($base + ['wbs' => '1.1.1', 'name' => 'Late <one>', 'start_date' => '2027-01-01', 'duration_days' => 2]);
        AwpActivity::create($base + ['wbs' => '1.1.2', 'name' => 'Soon', 'start_date' => '2027-01-09', 'duration_days' => 3]);
        AwpActivity::create($base + ['wbs' => '1.1.3', 'name' => 'Finished', 'status' => 'done', 'start_date' => '2027-01-01', 'duration_days' => 2]);

        $message = app(WorkPlanReminder::class)->message(CarbonImmutable::parse('2027-01-10'));

        $this->assertStringContainsString('Late &lt;one&gt;', $message);
        $this->assertStringContainsString('Soon', $message);
        $this->assertStringNotContainsString('Finished', $message);
        $this->assertNull(app(WorkPlanReminder::class)->message(CarbonImmutable::parse('2026-01-01')));
    }

    public function test_a_focal_person_edits_every_unit_they_are_focal_of(): void
    {
        $this->headings('1.1', '3.1', '4.1');
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $user = $this->member(1);
        $this->actingAs($admin)->putJson('/api/awp/focals/3', ['user_id' => $user->id])->assertOk();

        $this->actingAs($user->fresh())->getJson('/api/awp/focals')->assertOk()->assertJsonPath('data.0.name', $user->name);
        $this->postJson('/api/awp/activities', $this->row(['unit' => 3, 'parent' => '3.1', 'person_user_id' => $user->id]))->assertCreated();
        $this->postJson('/api/awp/activities', $this->row(['unit' => 4, 'parent' => '4.1']))->assertForbidden();
        // Only an Administrator chooses: it gives editing rights.
        $this->putJson('/api/awp/focals/4', ['user_id' => $user->id])->assertForbidden();

        // Removed as focal: the other unit is closed again, their own stays.
        $this->actingAs($admin)->putJson('/api/awp/focals/3', ['name' => 'Typed name'])->assertOk();
        $this->actingAs($user->fresh())->postJson('/api/awp/activities', $this->row(['unit' => 3, 'parent' => '3.1']))->assertForbidden();
        $this->postJson('/api/awp/activities', $this->row(['name' => 'Own unit still open']))->assertCreated();
    }

    public function test_the_role_goes_when_someone_is_no_longer_member_or_focal(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $user = User::factory()->create(['is_active' => true]);

        $this->actingAs($admin)->putJson('/api/awp/focals/5', ['user_id' => $user->id])->assertOk();
        $this->assertSame([5], $user->fresh()->awpUnits());
        $this->actingAs($user->fresh())->getJson('/api/awp/activities?year=2027')->assertOk();

        $this->actingAs($admin)->putJson('/api/awp/focals/5', [])->assertOk();
        $this->actingAs($user->fresh())->getJson('/api/awp/activities?year=2027')->assertForbidden();
    }

    public function test_arranging_puts_related_activities_together_and_keeps_their_data(): void
    {
        $add = fn (string $wbs, string $name) => AwpActivity::create(['year' => 2027, 'unit' => 1, 'wbs' => $wbs, 'name' => $name]);
        $exam = $add('1.1.1', 'S1 exam');
        $other = $add('1.1.2', 'Something else');
        $grade = $add('1.1.3', 'E-grade sent to lecturers');

        $arranger = app(\App\Services\Awp\WorkPlanArranger::class);
        $this->assertSame(2, $arranger->arrange(2027));
        $this->assertSame(['1.1.3', '1.1.2', '1.1.1'], [$exam->fresh()->wbs, $other->fresh()->wbs, $grade->fresh()->wbs]);
        $this->assertSame(0, $arranger->arrange(2027));
    }

    public function test_an_exported_file_brings_changes_back_only_for_units_the_user_may_edit(): void
    {
        $this->headings('1.1', '3.1');
        $mine = AwpActivity::create(['year' => 2027, 'unit' => 1, 'wbs' => '1.1.1', 'name' => '=Old name', 'status' => 'not_started']);
        AwpActivity::create(['year' => 2027, 'unit' => 3, 'wbs' => '3.1.1', 'name' => 'Grading work', 'status' => 'not_started']);
        $user = $this->member(1);
        $path = app(\App\Services\Awp\WorkPlanTransfer::class)->export(2027, [1, 3]);
        $send = fn (bool $dry) => $this->actingAs($user)->post('/api/awp/import', [
            'year' => 2027, 'dry_run' => $dry ? '1' : '0',
            'file' => new \Illuminate\Http\UploadedFile($path, 'plan.xlsx', null, null, true),
        ], ['Accept' => 'application/json']);

        // Unchanged file: nothing to do, and unit 3 is not this member's.
        $send(true)->assertOk()->assertJsonPath('data.updated', 0)->assertJsonPath('data.unchanged', 2)->assertJsonPath('data.other_units', 2);

        // The activity changed here afterwards: the file's older values would change it back.
        $mine->update(['name' => 'Newer name']);
        $send(true)->assertOk()->assertJsonPath('data.updated', 1);
        $this->assertSame('Newer name', $mine->fresh()->name);
        $send(false)->assertOk()->assertJsonPath('data.updated', 1);
        $this->assertSame('=Old name', $mine->fresh()->name);

        // A removed activity comes back as a new one.
        $mine->delete();
        $send(false)->assertOk()->assertJsonPath('data.added', 1);
        $this->get('/api/awp/export?year=2027&unit=1')->assertOk();
    }
}
