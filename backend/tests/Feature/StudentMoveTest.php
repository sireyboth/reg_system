<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** "Move students": one batch + year + semester to a later semester, all at once. */
class StudentMoveTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Batch $b23;

    private Campus $main;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->b23 = Batch::create(['code' => 'B23', 'name_en' => 'B23']);
        $this->main = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
    }

    /** A B23 student whose history ends at Y2S1 with $status. */
    private function student(string $status = 'active', array $attributes = []): Student
    {
        $student = Student::factory()->create(['batch_id' => $this->b23->id, 'campus_id' => $this->main->id, ...$attributes]);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => 'active']);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 2, 'status' => 'active']);
        $student->termRecords()->create(['year_level' => 2, 'semester' => 1, 'status' => $status]);

        return $student->refresh();
    }

    private function query(array $extra = []): array
    {
        return ['batch_id' => $this->b23->id, 'year_level' => 2, 'semester' => 1, 'to_year_level' => 2, 'to_semester' => 2, ...$extra];
    }

    public function test_preview_lists_who_moves_and_why_others_are_skipped(): void
    {
        $active = $this->student('active');
        $unpaid = $this->student('unpaid');      // Unpaid is still Active: moves
        $dropout = $this->student('dropout');    // not studying: stays
        $other = Student::factory()->create(['campus_id' => $this->main->id, 'batch_id' => Batch::create(['code' => 'B22', 'name_en' => 'B22'])->id]); // other batch: not listed
        $other->termRecords()->create(['year_level' => 2, 'semester' => 1, 'status' => 'active']);

        $response = $this->actingAs($this->admin)->getJson('/api/student-moves/preview?'.http_build_query($this->query()))
            ->assertOk()->assertJsonPath('total', 3)->assertJsonPath('moving', 2);

        $reasons = collect($response->json('students'))->pluck('skip_reason', 'id');
        $this->assertNull($reasons[$active->id]);
        $this->assertNull($reasons[$unpaid->id]);
        $this->assertSame('not_active', $reasons[$dropout->id]);
    }

    public function test_move_adds_the_new_semester_as_unpaid_and_keeps_history(): void
    {
        $a = $this->student('active');
        $b = $this->student('unpaid');
        $drop = $this->student('dropout');

        $this->actingAs($this->admin)->postJson('/api/student-moves', [
            ...$this->query(), 'status' => 'unpaid', 'registered_at' => '2026-12-18 09:00',
            'student_ids' => [$a->id, $b->id, $drop->id],
        ])->assertOk()->assertJsonPath('moved', 2)->assertJsonPath('skipped.0.skip_reason', 'not_active');

        foreach ([$a, $b] as $s) {
            $s->refresh();
            $this->assertSame([2, 2], [$s->current_year_level, $s->current_semester]);
            // The batch never changes, and the earlier semesters are untouched.
            $this->assertSame($this->b23->id, $s->batch_id);
            $this->assertSame(['Y1S1', 'Y1S2', 'Y2S1', 'Y2S2'], $s->termRecords()->orderBy('year_level')->orderBy('semester')->get()->map->label()->all());
            $this->assertSame('unpaid', $s->termRecords()->where('year_level', 2)->where('semester', 2)->value('status'));
            // Change log: the new semester is recorded against the student, by the user who moved it.
            $this->assertDatabaseHas('activity_logs', ['subject_id' => $s->id, 'record_type' => 'StudentTermRecord', 'event' => 'created', 'causer_id' => $this->admin->id]);
        }
        $this->assertSame([2, 1], [$drop->refresh()->current_year_level, $drop->current_semester]);
    }

    public function test_moving_twice_never_doubles_a_semester(): void
    {
        $s = $this->student();
        $payload = [...$this->query(), 'status' => 'unpaid', 'registered_at' => '2026-12-18', 'student_ids' => [$s->id]];

        $this->actingAs($this->admin)->postJson('/api/student-moves', $payload)->assertOk()->assertJsonPath('moved', 1);
        // Second time the student is no longer in Y2S1: reported, nothing added.
        $this->actingAs($this->admin)->postJson('/api/student-moves', $payload)->assertOk()
            ->assertJsonPath('moved', 0)->assertJsonPath('skipped.0.skip_reason', 'not_found');

        $this->assertSame(1, $s->termRecords()->where('year_level', 2)->where('semester', 2)->count());
    }

    public function test_a_student_who_already_has_the_target_semester_is_skipped(): void
    {
        $s = $this->student();
        // An odd history: Y2S2 already recorded while the current placement still says Y2S1.
        $s->termRecords()->create(['year_level' => 2, 'semester' => 2, 'status' => 'active']);
        Student::query()->whereKey($s->id)->update(['current_year_level' => 2, 'current_semester' => 1]);

        $this->actingAs($this->admin)->getJson('/api/student-moves/preview?'.http_build_query($this->query()))
            ->assertOk()->assertJsonPath('moving', 0)->assertJsonPath('students.0.skip_reason', 'already');
    }

    public function test_only_forward_and_permission_and_campus_limits_apply(): void
    {
        $s = $this->student();

        // Backwards (or the same semester) is refused.
        $this->actingAs($this->admin)->getJson('/api/student-moves/preview?'.http_build_query($this->query(['to_year_level' => 1, 'to_semester' => 2])))
            ->assertUnprocessable()->assertJsonValidationErrors('to_semester');

        // View permission only: can preview, cannot move.
        $viewer = User::factory()->create(['is_active' => true]);
        $role = Role::create(['name' => 'Move viewer']);
        $role->permissions()->sync(Permission::whereIn('key', ['student-moves.view'])->pluck('id'));
        $viewer->roles()->attach($role->id);
        $this->actingAs($viewer)->getJson('/api/student-moves/preview?'.http_build_query($this->query()))->assertOk();
        $this->actingAs($viewer)->postJson('/api/student-moves', [...$this->query(), 'status' => 'unpaid', 'registered_at' => '2026-12-18', 'student_ids' => [$s->id]])
            ->assertForbidden();

        // A user limited to another campus neither sees nor moves this student.
        $north = Campus::create(['code' => 'NTH', 'name_en' => 'North']);
        $limited = User::factory()->create(['is_active' => true]);
        $limited->roles()->attach($this->admin->roles->first()->id);
        $limited->campuses()->attach($north->id);
        $this->actingAs($limited)->getJson('/api/student-moves/preview?'.http_build_query($this->query()))->assertOk()->assertJsonPath('total', 0);
        $this->actingAs($limited)->postJson('/api/student-moves', [...$this->query(), 'status' => 'unpaid', 'registered_at' => '2026-12-18', 'student_ids' => [$s->id]])
            ->assertOk()->assertJsonPath('moved', 0);
        $this->assertSame(1, $s->refresh()->current_semester);
    }

    /** The Students list side panel: read the student, send the current record back with status Active. */
    public function test_marking_the_unpaid_semester_active_keeps_its_other_details(): void
    {
        $s = $this->student('unpaid');
        $s->termRecords()->where('year_level', 2)->where('semester', 1)->update(['registered_at' => '2026-12-18 09:30:00', 'note' => 'Moved']);

        // Records come ordered by year and semester, so the last one is the current Y2S1.
        $current = collect($this->actingAs($this->admin)->getJson("/api/students/{$s->id}")->assertOk()->json('data.term_records'))->last();
        $this->assertSame('unpaid', $current['status']);

        $this->putJson("/api/students/{$s->id}/term-records/{$current['id']}", [
            ...collect($current)->only(['year_level', 'semester', 'academic_year_id', 'class_group_id', 'registered_at', 'note'])->all(),
            'status' => 'active',
        ])->assertOk()->assertJsonPath('data.status', 'active');

        $record = $s->termRecords()->findOrFail($current['id']);
        $this->assertSame('2026-12-18 09:30:00', $record->registered_at->format('Y-m-d H:i:s'));
        $this->assertSame('Moved', $record->note);
        $this->assertSame(3, $s->termRecords()->count());
        $this->assertSame([2, 1], [$s->refresh()->current_year_level, $s->current_semester]);

        // A view-only user cannot change it.
        $viewer = User::factory()->create(['is_active' => true]);
        $role = Role::create(['name' => 'Viewer']);
        $role->permissions()->sync(Permission::whereIn('key', ['students.view'])->pluck('id'));
        $viewer->roles()->sync([$role->id]);
        $this->actingAs($viewer)->putJson("/api/students/{$s->id}/term-records/{$current['id']}", [...$current, 'status' => 'unpaid'])->assertForbidden();
    }
}
