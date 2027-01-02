<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use OpenSpout\Reader\XLSX\Reader;
use Tests\TestCase;

class AuditLogTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        Campus::create(['code' => 'MAIN', 'name_en' => 'Main Campus']);
        Campus::create(['code' => 'SMC', 'name_en' => 'Second Campus']);
        Batch::create(['code' => 'G12', 'name_en' => 'Generation 12']);
        Intake::create(['code' => 'OCT26', 'name_en' => 'October 2026']);
    }

    private function createStudent(string $code, string $campusCode, string $name = 'Sok Dara'): int
    {
        return $this->actingAs($this->admin)->postJson('/api/students', [
            'student_code' => $code,
            'batch_id' => Batch::first()->id,
            'name_kh' => 'សុខ ដារ៉ា',
            'name_en' => $name,
            'gender' => 'M',
            'date_of_birth' => '2005-04-12',
            'degree_type_id' => DegreeType::where('code', 'BACH')->value('id'),
            'shift_id' => Shift::where('code', 'MOR')->value('id'),
            'major_id' => Major::first()->id,
            'campus_id' => Campus::where('code', $campusCode)->value('id'),
            'intake_id' => Intake::first()->id,
            'status' => 'new',
            'registered_at' => '2026-10-01',
        ])->assertCreated()->json('data.id');
    }

    /** A user who may read the audit log, optionally limited to some campuses. */
    private function auditor(array $campusCodes = []): User
    {
        $role = Role::create(['name' => 'Auditor']);
        $role->permissions()->attach(Permission::where('key', 'audit-log.view')->pluck('id'));
        $user = User::create(['name' => 'Audit Person', 'email' => 'audit@example.com', 'password' => 'Password123', 'is_active' => true]);
        $user->roles()->attach($role);
        $user->campuses()->attach(Campus::whereIn('code', $campusCodes)->pluck('id'));

        return $user;
    }

    public function test_audit_log_needs_its_permission(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();

        $this->actingAs($staff)->getJson('/api/admin/audit-logs')->assertForbidden();
        $this->actingAs($staff)->getJson('/api/admin/audit-logs/summary')->assertForbidden();
        $this->actingAs($this->auditor())->getJson('/api/admin/audit-logs')->assertOk();
    }

    public function test_sign_ins_are_logged_with_ip_and_failed_ones_against_the_account(): void
    {
        $this->postJson('/login', ['email' => 'admin@example.com', 'password' => 'wrong'])->assertUnprocessable();
        $this->postJson('/login', ['email' => 'nobody@example.com', 'password' => 'wrong'])->assertUnprocessable();
        $this->postJson('/login', ['email' => 'admin@example.com', 'password' => 'Admin@12345'])->assertOk();

        $lines = ActivityLog::where('record_type', 'Session')->orderBy('id')->get();
        $this->assertSame(['login_failed', 'login'], $lines->pluck('event')->all(), 'Unknown emails are not logged');
        $this->assertSame($this->admin->id, $lines[0]->subject_id);
        $this->assertNull($lines[0]->causer_id);
        $this->assertSame($this->admin->id, $lines[1]->causer_id);
        $this->assertSame('127.0.0.1', $lines[1]->ip_address);

        // Signing in only touches last_login_at, which must not add a "User updated" line.
        $this->assertFalse(ActivityLog::where('record_type', 'User')->where('event', 'updated')->exists());

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?area=sign-ins')
            ->assertOk()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.event', 'login')
            ->assertJsonPath('data.0.subject.label', $this->admin->name);
    }

    public function test_passwords_are_never_written_to_the_log(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/admin/users', [
            'name' => 'Reg One', 'email' => 'reg1@example.com', 'password' => 'Secret-Pass-1', 'role_ids' => [],
        ])->assertCreated()->json('data.id');
        $this->actingAs($this->admin)->putJson("/api/admin/users/{$id}", [
            'name' => 'Reg One', 'email' => 'reg1@example.com', 'password' => 'Other-Pass-2', 'role_ids' => [],
        ])->assertOk();

        $all = ActivityLog::where('subject_id', $id)->where('subject_type', (new User)->getMorphClass())->get();
        $text = $all->toJson();
        $this->assertStringNotContainsString('Secret-Pass-1', $text);
        $this->assertStringNotContainsString('Other-Pass-2', $text);
        $this->assertStringNotContainsString(User::find($id)->password, $text, 'Not even the hash');

        $update = $all->firstWhere('event', 'updated');
        $this->assertSame(['password' => ActivityLog::HIDDEN_VALUE], $update->properties['new']);
    }

    public function test_role_and_campus_changes_are_logged_by_name(): void
    {
        $staffRole = Role::where('name', 'Staff')->firstOrFail();
        $staff = User::where('email', 'staff@example.com')->firstOrFail();

        $this->actingAs($this->admin)->putJson("/api/admin/users/{$staff->id}", [
            'name' => $staff->name, 'email' => $staff->email, 'role_ids' => [$staffRole->id],
            'campus_ids' => [Campus::where('code', 'MAIN')->value('id')],
        ])->assertOk();

        $line = ActivityLog::where('record_type', 'UserAccess')->sole();
        $this->assertSame(['campuses' => []], $line->properties['old'], 'Roles did not change, so only campuses are logged');
        $this->assertSame(['campuses' => ['Main Campus']], $line->properties['new']);

        $this->actingAs($this->admin)->putJson("/api/admin/roles/{$staffRole->id}", [
            'name' => 'Staff', 'description' => null, 'permissions' => ['dashboard.view', 'students.view'],
        ])->assertOk();

        $perm = ActivityLog::where('record_type', 'RolePermissions')->sole();
        $this->assertContains('students.view', $perm->properties['new']['permissions']);
    }

    public function test_a_deleted_user_is_still_named_on_their_changes(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/admin/users', [
            'name' => 'Temp Clerk', 'email' => 'temp@example.com', 'password' => 'Password123',
            'role_ids' => [Role::where('is_super', true)->value('id')],
        ])->assertCreated()->json('data.id');
        $clerk = User::findOrFail($id);

        $this->actingAs($clerk)->postJson('/api/setup/majors', ['code' => 'IT', 'name_en' => 'IT', 'faculty_id' => Faculty::first()->id])
            ->assertCreated();
        $this->actingAs($this->admin)->deleteJson("/api/admin/users/{$id}")->assertOk();

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?area=setup')
            ->assertOk()
            ->assertJsonPath('data.0.record_type', 'Major')
            ->assertJsonPath('data.0.causer.name', 'Temp Clerk')
            ->assertJsonPath('data.0.causer.deleted', true);

        // The deleted user's own line still names them from the logged values.
        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?area=users&event=deleted')
            ->assertJsonPath('data.0.subject.label', 'Temp Clerk')
            ->assertJsonPath('data.0.subject.exists', false);
    }

    public function test_campus_limited_auditor_only_sees_their_campus_students(): void
    {
        $this->createStudent('0022909', 'MAIN', 'Main Student');
        $this->createStudent('0033001', 'SMC', 'Other Student');

        $auditor = $this->auditor(['MAIN']);
        $response = $this->actingAs($auditor)->getJson('/api/admin/audit-logs?area=students')->assertOk();

        $this->assertSame(['0022909'], collect($response->json('data'))->pluck('subject.code')->unique()->values()->all());

        // The cards count the same lines the list shows: everything except the other campus's student.
        $otherId = Student::withoutGlobalScopes()->where('student_code', '0033001')->value('id');
        $hidden = ActivityLog::where('subject_type', (new Student)->getMorphClass())->where('subject_id', $otherId)->count();
        $visible = $this->actingAs($auditor)->getJson('/api/admin/audit-logs')->json('meta.total');
        $this->assertGreaterThan(0, $hidden);
        $this->assertSame(ActivityLog::count() - $hidden, $visible);
        $this->actingAs($auditor)->getJson('/api/admin/audit-logs/summary')->assertOk()->assertJsonPath('stats.week_total', $visible);
    }

    public function test_search_finds_lines_by_student_id_or_by_user(): void
    {
        $this->createStudent('0022909', 'MAIN');
        $this->createStudent('0033001', 'MAIN', 'Chan Vanna');

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?search=0033001')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.subject.label', 'Chan Vanna')
            ->assertJsonPath('data.0.subject.type', 'student');

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?search='.urlencode($this->admin->name).'&area=students')
            ->assertJsonCount(2, 'data');

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?from='.urlencode(now()->addHour()->toIso8601String()))
            ->assertJsonCount(0, 'data');
    }

    public function test_each_tab_shows_only_its_own_kind_of_change(): void
    {
        $student = Student::findOrFail($this->createStudent('0022909', 'MAIN'));
        ActivityLog::query()->where('record_type', '!=', 'Student')->delete();
        $other = Major::create(['code' => 'IT', 'name_en' => 'IT', 'faculty_id' => Faculty::first()->id]);
        $evening = Shift::where('code', '!=', 'MOR')->value('id');

        $student->update(['shift_id' => $evening]);
        $student->update(['major_id' => $other->id]);
        $student->update(['phone' => '012345678']);
        $student->update(['campus_id' => Campus::where('code', 'SMC')->value('id')]);
        // Cleared, not replaced: the new value is null and still counts as a change.
        $student->update(['note' => 'x', 'class_group_id' => null]);
        ActivityLog::record($student, 'Student', null, 'updated', ['old' => ['shift_id' => $evening], 'new' => ['shift_id' => null]]);
        ActivityLog::record($student, 'StudentTermRecord', 1, 'updated', ['old' => ['status' => 'active'], 'new' => ['status' => 'unpaid']]);
        ActivityLog::record($student, 'StudentTermRecord', 1, 'updated', ['old' => ['registered_at' => null], 'new' => ['registered_at' => '2026-10-01']]);
        ActivityLog::record($student, 'CampusTransfer', 1, 'created', ['new' => ['to_campus_id' => 2]]);
        // Typed into one class only: not an enrollment.
        ActivityLog::record($student, 'Student', null, 'created', ['new' => ['class_only' => true]]);
        $student->delete();

        $count = fn (string $tab) => $this->actingAs($this->admin)->getJson("/api/admin/audit-logs?category={$tab}")->assertOk()->json('meta.total');
        $this->assertSame(
            ['enrollment' => 1, 'shift' => 2, 'major' => 1, 'batch' => 0, 'campus' => 2, 'status' => 1, 'scholarship' => 0, 'deleted' => 1],
            collect(['enrollment', 'shift', 'major', 'batch', 'campus', 'status', 'scholarship', 'deleted'])->mapWithKeys(fn ($tab) => [$tab => $count($tab)])->all(),
        );

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?category=nothing')->assertUnprocessable();
        // A tab must not open what a campus-limited user cannot see: the student is at SMC now.
        $this->actingAs($this->auditor(['MAIN']))->getJson('/api/admin/audit-logs?category=shift')->assertOk()->assertJsonPath('meta.total', 0);
    }

    /** The rows of a downloaded .xlsx, header included. */
    private function sheet(string $url): array
    {
        $file = $this->actingAs($this->admin)->get($url)->assertOk()->assertDownload()->baseResponse->getFile()->getPathname();
        $reader = new Reader;
        $reader->open($file);
        $rows = [];
        foreach ($reader->getSheetIterator() as $sheet) {
            foreach ($sheet->getRowIterator() as $row) {
                $rows[] = $row->toArray();
            }
        }
        $reader->close();

        return $rows;
    }

    public function test_each_tab_is_exported_with_its_own_columns(): void
    {
        $student = Student::findOrFail($this->createStudent('0022909', 'MAIN'));
        $this->createStudent('0033001', 'MAIN', 'Chan Vanna');
        $evening = Shift::where('code', '!=', 'MOR')->firstOrFail();
        $student->update(['shift_id' => $evening->id]);

        $rows = $this->sheet('/api/admin/audit-logs/export?category=shift');
        $this->assertCount(2, $rows);
        $this->assertSame(['Old shift', 'New shift', 'Changed by'], array_slice($rows[0], 5, 3));
        $this->assertSame('0022909', $rows[1][2], 'The ID keeps its zeros');
        $this->assertSame([Shift::where('code', 'MOR')->value('name_en'), $evening->name_en, $this->admin->name], array_slice($rows[1], 5, 3));

        // The shift the student was registered in, not the one they have now. The search applies to the file too.
        $rows = $this->sheet('/api/admin/audit-logs/export?category=enrollment&search=0022909');
        $this->assertCount(2, $rows);
        $this->assertSame(['Added', 'Computer Science', 'G12', 'Main Campus', Shift::where('code', 'MOR')->value('name_en')], array_slice($rows[1], 5, 5));

        foreach (['', '?category=campus', '?category=status', '?category=deleted'] as $query) {
            $this->assertNotEmpty($this->sheet('/api/admin/audit-logs/export'.$query));
        }
        $this->assertSame('shift', ActivityLog::where('record_type', 'AuditLogExport')->orderBy('id')->first()->properties['new']['filters']['category']);
    }

    public function test_export_needs_its_own_permission_and_keeps_the_campus_limit(): void
    {
        $this->createStudent('0033001', 'SMC');
        $auditor = $this->auditor(['MAIN']);
        $this->actingAs($auditor)->getJson('/api/admin/audit-logs/export')->assertForbidden();

        $auditor->roles()->first()->permissions()->attach(Permission::where('key', 'audit-log.export')->value('id'));
        $this->actingAs(User::findOrFail($auditor->id))->get('/api/admin/audit-logs/export?category=enrollment')->assertOk();
        $this->assertSame(0, ActivityLog::where('record_type', 'AuditLogExport')->sole()->properties['new']['rows']);
    }

    public function test_status_lines_say_which_semester(): void
    {
        $student = Student::findOrFail($this->createStudent('0022909', 'MAIN'));
        $term = $student->termRecords()->create(['year_level' => 2, 'semester' => 1, 'status' => 'unpaid']);
        $term->update(['status' => 'active']);
        $tab = '/api/admin/audit-logs?category=status';

        // The edit's line holds only the status: the semester is read from the record.
        $this->assertSame(['status' => 'active'], ActivityLog::latest('id')->first()->properties['new']);
        $this->actingAs($this->admin)->getJson($tab)
            ->assertJsonPath('data.0.event', 'updated')
            ->assertJsonPath('data.0.term', ['year_level' => 2, 'semester' => 1])
            ->assertJsonPath('data.1.term', ['year_level' => 2, 'semester' => 1]);
        $row = $this->sheet('/api/admin/audit-logs/export?category=status')[1];
        $this->assertEquals([2, 1], array_slice($row, 5, 2));

        // Once the semester is removed, the edit no longer knows it; the line that added it still does.
        $term->delete();
        $this->actingAs($this->admin)->getJson($tab)
            ->assertJsonPath('data.0.term', null)
            ->assertJsonPath('data.1.term', ['year_level' => 2, 'semester' => 1]);
    }

    public function test_enrollment_lines_say_where_the_student_was_placed(): void
    {
        $id = $this->createStudent('0022909', 'MAIN');

        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?category=enrollment')
            ->assertJsonPath('data.0.placement.major_id', Major::first()->id)
            ->assertJsonPath('data.0.placement.batch_id', Batch::first()->id);

        // A restored student's line holds no values: the placement is read from the student.
        Student::findOrFail($id)->delete();
        Student::withTrashed()->findOrFail($id)->restore();
        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?category=enrollment')
            ->assertJsonPath('data.0.event', 'restored')
            ->assertJsonPath('data.0.placement.major_id', Major::first()->id);
    }

    public function test_prune_removes_only_old_sign_ins_by_default_and_logs_itself(): void
    {
        $old = now()->subDays(400);
        ActivityLog::query()->delete();
        $session = ActivityLog::record($this->admin, 'Session', null, 'login');
        $change = ActivityLog::record($this->admin, 'User', null, 'updated', ['old' => ['name' => 'A'], 'new' => ['name' => 'B']]);
        $recent = ActivityLog::record($this->admin, 'Session', null, 'login');
        ActivityLog::whereIn('id', [$session->id, $change->id])->update(['created_at' => $old]);

        $this->artisan('logs:prune', ['--days' => 365, '--dry-run' => true])->assertSuccessful();
        $this->assertSame(3, ActivityLog::count(), 'A dry run removes nothing');

        $this->artisan('logs:prune', ['--days' => 365])->assertSuccessful();
        $this->assertFalse(ActivityLog::whereKey($session->id)->exists());
        $this->assertTrue(ActivityLog::whereKey($change->id)->exists(), 'Change history stays without --all');
        $this->assertTrue(ActivityLog::whereKey($recent->id)->exists());
        $this->assertSame(1, ActivityLog::where('event', 'pruned')->sole()->properties['new']['lines']);

        $this->artisan('logs:prune', ['--days' => 365, '--all' => true, '--yes' => true])->assertSuccessful();
        $this->assertFalse(ActivityLog::whereKey($change->id)->exists());

        // The prune lines show on the page without a record behind them.
        $this->actingAs($this->admin)->getJson('/api/admin/audit-logs?event=pruned')
            ->assertOk()->assertJsonCount(2, 'data')->assertJsonPath('data.0.subject.exists', false);
    }

    public function test_prune_refuses_a_too_short_window(): void
    {
        $this->artisan('logs:prune', ['--days' => 5])->assertFailed();
    }
}
