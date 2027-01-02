<?php

namespace Tests\Feature;

use App\Models\Attendance\AttendanceClass;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\CampusTransfer;
use App\Models\DegreeType;
use App\Models\Exam\Lecturer;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use Carbon\Carbon;
use Carbon\CarbonImmutable;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** Campus Transfer: SMC to TK is Move Out at SMC, Move In at TK, and one Active student in the total. */
class CampusTransferTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $smc;

    private Campus $tk;

    private Batch $batch;

    private Shift $morning;

    private Shift $evening;

    private Major $major;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-21 02:00:00'); // Monday 09:00 in Phnom Penh
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->smc = Campus::create(['code' => 'T-SMC', 'name_en' => 'Test SMC']);
        $this->tk = Campus::create(['code' => 'T-TK', 'name_en' => 'Test TK']);
        $this->batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        $this->morning = Shift::firstOrCreate(['code' => 'MOR'], ['name_en' => 'Morning']);
        $this->evening = Shift::firstOrCreate(['code' => 'EVE'], ['name_en' => 'Evening']);
        $this->major = Major::create(['name_en' => 'Accounting', 'faculty_id' => Faculty::create(['name_en' => 'Business'])->id]);
    }

    private function student(string $status = 'active', ?Campus $campus = null): Student
    {
        $student = Student::factory()->create([
            'campus_id' => ($campus ?? $this->smc)->id, 'batch_id' => $this->batch->id, 'shift_id' => $this->morning->id, 'major_id' => $this->major->id,
            'degree_type_id' => DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id,
        ]);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => 'active']);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 2, 'status' => $status]);

        return $student->refresh();
    }

    private function payload(Student $student, array $overrides = []): array
    {
        return [
            'student_id' => $student->id, 'to_campus_id' => $this->tk->id, 'to_shift_id' => $this->evening->id, 'to_status' => 'campus_move_in',
            'moved_on' => '2026-12-21', 'reason' => 'Lives near the new campus', ...$overrides,
        ];
    }

    private function transfer(Student $student, array $overrides = []): int
    {
        return $this->actingAs($this->admin)->postJson('/api/campus-transfers', $this->payload($student, $overrides))->assertCreated()->json('data.id');
    }

    /** Step 1: leaves SMC for TK and waits. */
    private function moveOut(Student $student, array $overrides = []): int
    {
        return $this->actingAs($this->admin)->postJson('/api/campus-transfers', [
            'step' => 'move_out', 'student_id' => $student->id, 'to_campus_id' => $this->tk->id, 'moved_on' => '2026-12-15', 'reason' => 'Lives near TK', ...$overrides,
        ])->assertCreated()->json('data.id');
    }

    private function registerPayload(array $overrides = []): array
    {
        return [
            'to_campus_id' => $this->tk->id, 'to_shift_id' => $this->evening->id, 'to_status' => 'campus_move_in',
            'registered_on' => '2026-12-21', 'year_level' => 1, 'semester' => 2, ...$overrides,
        ];
    }

    /** @return array<string, array<string, int>> campus name => figures of the saved month */
    private function campusFigures(string $month): array
    {
        return collect($this->getJson('/api/monthly-report')->assertOk()->json('campuses'))->keyBy('label')->map(fn ($c) => $c['months'][$month] ?? [])->all();
    }

    private function saveMonth(string $month): void
    {
        $this->actingAs($this->admin)->postJson('/api/monthly-report/snapshots', ['month' => $month])->assertCreated();
    }

    private function attendanceClass(Campus $campus, array $overrides = []): AttendanceClass
    {
        return AttendanceClass::create([
            'campus_id' => $campus->id, 'batch_id' => $this->batch->id, 'shift_id' => $this->morning->id, 'major_id' => $this->major->id,
            'year_level' => 1, 'semester' => 2, 'subject' => 'Accounting', 'weekdays' => [1], 'start_time' => '08:00', 'end_time' => '10:00',
            'periods_per_meeting' => 1, 'late_after_minutes' => 15, 'starts_on' => '2026-12-01', 'ends_on' => '2027-03-31', 'auto_fill' => false, ...$overrides,
        ]);
    }

    /** @param  array<string, string>  $marks  date => status */
    private function attended(AttendanceClass $class, Student $student, array $marks): void
    {
        DB::table('attendance_class_students')->insert(['attendance_class_id' => $class->id, 'student_id' => $student->id, 'added_by_hand' => true, 'joined_on' => '2026-12-01']);
        foreach ($marks as $date => $status) {
            $session = $class->sessions()->create(['date' => $date, 'code' => substr(md5($class->id.$date), 0, 12), 'secret' => 'x', 'starts_at' => "$date 01:00:00", 'ends_at' => "$date 03:00:00", 'opened_at' => "$date 01:00:00", 'closed_at' => "$date 03:00:00"]);
            DB::table('attendance_records')->insert(['attendance_session_id' => $session->id, 'student_id' => $student->id, 'period' => 1, 'status' => $status, 'source' => 'manual']);
        }
    }

    private function userWith(array $permissions, ?Campus $campus = null): User
    {
        $role = Role::create(['name' => 'Role '.uniqid(), 'slug' => 'r'.uniqid()]);
        $role->permissions()->sync(Permission::whereIn('key', $permissions)->pluck('id'));
        $user = User::factory()->create(['is_active' => true]);
        $user->roles()->sync([$role->id]);
        if ($campus) {
            $user->campuses()->sync([$campus->id]);
        }

        return $user;
    }

    public function test_the_student_moves_and_every_semester_keeps_its_campus(): void
    {
        $student = $this->student();
        $this->transfer($student);

        $student->refresh();
        $this->assertSame([$this->tk->id, $this->evening->id], [$student->campus_id, $student->shift_id]);
        $this->assertSame(1, Student::where('student_code', $student->student_code)->count()); // still one registration
        [$first, $second] = $student->termRecords()->get()->all();
        $this->assertSame(['active', 'campus_move_in'], [$first->status, $second->status]);

        $this->getJson("/api/students/{$student->id}")->assertOk()
            ->assertJsonPath("data.term_campuses.{$first->id}", ['campus' => 'T-SMC', 'from' => null])
            ->assertJsonPath("data.term_campuses.{$second->id}", ['campus' => 'T-TK', 'from' => 'T-SMC']);
        $this->assertDatabaseHas('activity_logs', ['subject_id' => $student->id, 'record_type' => 'CampusTransfer', 'event' => 'created', 'causer_id' => $this->admin->id]);
    }

    public function test_saved_month_is_move_out_at_the_old_campus_and_counted_once_in_the_total(): void
    {
        $student = $this->student();
        $this->student();
        $this->saveMonth('2026-11');
        $this->transfer($student);
        $this->saveMonth('2026-12');

        $all = $this->getJson('/api/monthly-report')->assertOk()
            ->assertJsonPath('months.1.values.total', 2)
            ->assertJsonPath('months.1.values.active', 2)
            ->assertJsonPath('months.1.values.campus_move_in', 1)
            ->assertJsonPath('months.1.values.drop', 0)
            ->assertJsonPath('snapshots.0.row_count', 2)
            ->assertJsonPath('compare.target_values.active', 2)
            ->assertJsonPath('compare.movement.changed_campus', 1)
            ->json();
        $campus = collect($all['campuses'])->keyBy('label')->map(fn ($c) => $c['months']['2026-12']);
        $this->assertSame([2, 1, 1, 1], [$campus['Test SMC']['total'], $campus['Test SMC']['active'], $campus['Test SMC']['drop'], $campus['Test SMC']['campus_move_out']]);
        $this->assertSame([1, 1, 0], [$campus['Test TK']['total'], $campus['Test TK']['campus_move_in'], $campus['Test TK']['drop']]);
        // The sheet has SMC's Move Out line, marked so the page leaves it out of "all campuses".
        $grid = collect($all['compare']['grid']['rows'])->where('month', '2026-12');
        $this->assertSame([$this->smc->id], $grid->where('campus_only', true)->pluck('campus_id')->values()->all());
        $this->assertSame(2, $grid->where('campus_only', false)->sum('values.total'));

        // One campus alone, by filter or because the user only has that campus.
        $this->getJson("/api/monthly-report?campus_id={$this->smc->id}")->assertJsonPath('months.1.values.campus_move_out', 1);
        $this->actingAs($this->userWith(['monthly-report.view'], $this->smc))->getJson('/api/monthly-report')->assertJsonPath('months.1.values.campus_move_out', 1);
    }

    public function test_student_report_shows_the_move_on_both_campuses(): void
    {
        $student = $this->student();
        $this->student();
        $this->student('active', $this->tk);
        $this->saveMonth('2026-11');
        $this->transfer($student);
        $this->saveMonth('2026-12');

        $groups = collect($this->getJson('/api/reports/student-report')->assertOk()->json('sections.0.groups'))->keyBy('label')->map(fn ($g) => $g['current']);
        $this->assertSame([1, 1, 1], [$groups['Test SMC']['active'], $groups['Test SMC']['campus_move_out'], $groups['Test SMC']['left_total']]);
        $this->assertSame([2, 1, 0], [$groups['Test TK']['active'], $groups['Test TK']['campus_move_in'], $groups['Test TK']['left_total']]);
        $this->assertSame([3, 0], [$groups['All campuses']['active'], $groups['All campuses']['left_total']]);
    }

    public function test_live_statistics_give_the_same_figures_as_the_saved_month(): void
    {
        $student = $this->student();
        $this->student();
        $this->transfer($student);
        $this->saveMonth('2026-12');

        foreach ([null, $this->smc->id, $this->tk->id] as $campus) {
            $query = $campus ? "&campus_id={$campus}" : '';
            $saved = $this->getJson('/api/monthly-report?target=2026-12'.$query)->assertOk()->json('months.0.values');
            $live = collect($this->getJson('/api/reports/monthly-statistics?month=2026-12'.$query)->assertOk()->json('by_month.months'))->last()['values'];
            $this->assertEquals($saved, $live, 'campus '.($campus ?? 'all'));
        }
    }

    public function test_an_unpaid_student_can_stay_unpaid(): void
    {
        $student = $this->student('unpaid');
        $this->transfer($student, ['to_status' => 'unpaid']);
        $this->saveMonth('2026-12');

        $campus = collect($this->getJson('/api/monthly-report')->json('campuses'))->keyBy('label')->map(fn ($c) => $c['months']['2026-12']);
        $this->assertSame([1, 1], [$campus['Test TK']['active'], $campus['Test TK']['unpaid']]);
        $this->assertSame([0, 1], [$campus['Test SMC']['active'], $campus['Test SMC']['campus_move_out']]);
    }

    public function test_what_cannot_be_transferred(): void
    {
        $this->actingAs($this->admin);
        $this->postJson('/api/campus-transfers', $this->payload($this->student('dropout')))->assertJsonValidationErrors('student_id');
        $this->postJson('/api/campus-transfers', $this->payload($this->student(), ['to_campus_id' => $this->smc->id]))->assertJsonValidationErrors('to_campus_id');
        $this->postJson('/api/campus-transfers', $this->payload($this->student(), ['moved_on' => '2026-12-22']))->assertJsonValidationErrors('moved_on');
        $this->postJson('/api/campus-transfers', $this->payload($this->student(), ['reason' => ' ']))->assertJsonValidationErrors('reason');
        $this->assertSame(0, CampusTransfer::count());
    }

    public function test_access_follows_the_permission_and_the_campus(): void
    {
        $student = $this->student();
        $this->actingAs($this->userWith(['campus-transfers.view']))->postJson('/api/campus-transfers', $this->payload($student))->assertForbidden();
        // SMC staff cannot place a student at TK, and TK staff do not see SMC's student.
        $this->actingAs($this->userWith(['campus-transfers.create'], $this->smc))->postJson('/api/campus-transfers', $this->payload($student))->assertJsonValidationErrors('to_campus_id');
        $this->actingAs($this->userWith(['campus-transfers.create'], $this->tk))->postJson('/api/campus-transfers', $this->payload($student))->assertNotFound();

        $id = $this->transfer($student);
        // Both campuses see the move; a third one does not.
        $third = Campus::create(['code' => 'T-3', 'name_en' => 'Third']);
        foreach ([[$this->smc, 1], [$this->tk, 1], [$third, 0]] as [$campus, $count]) {
            $this->actingAs($this->userWith(['campus-transfers.view'], $campus))->getJson('/api/campus-transfers')->assertOk()->assertJsonCount($count, 'data')->assertJsonPath('counts.total', $count);
        }
        $this->actingAs($this->userWith(['campus-transfers.view']))->deleteJson("/api/campus-transfers/{$id}")->assertForbidden();
        $this->getJson('/api/campus-transfers/export')->assertForbidden();
        $this->actingAs($this->admin)->get('/api/campus-transfers/export?search='.$student->student_code)->assertOk()->assertDownload();
    }

    public function test_attendance_of_the_old_campus_is_kept_apart_from_the_new_marks(): void
    {
        $student = $this->student();
        $old = $this->attendanceClass($this->smc);
        $new = $this->attendanceClass($this->tk, ['shift_id' => $this->evening->id]);
        $other = $this->attendanceClass($this->tk, ['subject' => 'Law', 'batch_id' => Batch::create(['code' => 'B23', 'name_en' => 'B23'])->id]);
        // The mark of 21 December is after the move date below: not the student's any more.
        $this->attended($old, $student, ['2026-12-07' => 'present', '2026-12-14' => 'unexcused', '2026-12-21' => 'unexcused']);

        $this->actingAs($this->admin)->getJson("/api/campus-transfers/student/{$student->id}?to_campus_id={$this->tk->id}")->assertOk()
            ->assertJsonPath('data.leaving.0.id', $old->id)->assertJsonCount(1, 'data.joining')->assertJsonPath('data.joining.0.id', $new->id);
        // A class of another batch is ignored even when it is sent.
        $this->transfer($student, ['moved_on' => '2026-12-15', 'class_ids' => [$new->id, $other->id]]);

        $line = fn ($class) => DB::table('attendance_class_students')->where('attendance_class_id', $class->id)->where('student_id', $student->id)->first();
        $this->assertSame('2026-12-15', substr($line($old)->left_on, 0, 10));
        $this->assertNull($line($new)->left_on);
        $this->assertNull($line($other));
        $this->assertSame(3, DB::table('attendance_records')->where('student_id', $student->id)->count());

        $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()
            ->assertJsonCount(1, 'data.0.subjects')->assertJsonPath('data.0.subjects.0.class_id', $new->id)->assertJsonPath('data.0.subjects.0.totals.unexcused', 0)
            ->assertJsonCount(1, 'data.0.before_transfer')->assertJsonPath('data.0.before_transfer.0.campus.name_en', 'Test SMC')
            ->assertJsonPath('data.0.before_transfer.0.totals.present', 1)->assertJsonPath('data.0.before_transfer.0.absences', 1);
        $this->getJson("/api/attendance/classes/{$new->id}")->assertOk()
            ->assertJsonPath('data.students.0.moved_from.campus', 'Test SMC')->assertJsonPath('data.students.0.moved_from.attendance.0.absences', 1);
        $this->getJson("/api/attendance/classes/{$old->id}")->assertOk()->assertJsonPath('data.left.0.id', $student->id);
    }

    public function test_absences_of_the_same_subject_count_together_after_the_move(): void
    {
        $student = $this->student();
        $old = $this->attendanceClass($this->smc);
        $oldLaw = $this->attendanceClass($this->smc, ['subject' => 'Law']);
        $new = $this->attendanceClass($this->tk, ['subject' => 'accounting ', 'shift_id' => $this->evening->id]); // same subject, typed differently
        $this->attended($old, $student, ['2026-12-01' => 'unexcused', '2026-12-02' => 'unexcused', '2026-12-03' => 'excused', '2026-12-04' => 'unexcused', '2026-12-07' => 'late', '2026-12-18' => 'unexcused']);
        $this->attended($oldLaw, $student, ['2026-12-02' => 'unexcused']);
        $this->transfer($student, ['moved_on' => '2026-12-15', 'class_ids' => [$new->id]]);
        foreach (['2026-12-16', '2026-12-17'] as $date) { // 4 before the move + 2 after = the first warning (6)
            $session = $new->sessions()->create(['date' => $date, 'code' => substr(md5($date), 0, 12), 'secret' => 'x', 'starts_at' => "$date 01:00:00", 'ends_at' => "$date 03:00:00", 'opened_at' => "$date 01:00:00", 'closed_at' => "$date 03:00:00"]);
            DB::table('attendance_records')->insert(['attendance_session_id' => $session->id, 'student_id' => $student->id, 'period' => 1, 'status' => 'unexcused', 'source' => 'manual']);
        }

        $same = ['absences' => 6, 'absences_before' => 4];
        $class = $this->getJson("/api/attendance/classes/{$new->id}")->assertOk()->json('data.students.0');
        $this->assertSame($same, array_intersect_key($class, $same));
        $this->assertSame(['warning', 2, 0], [$class['alert']['key'], $class['totals']['unexcused'], (int) $class['score']]);
        $this->assertSame(['Accounting' => true, 'Law' => false], collect($class['moved_from']['attendance'])->pluck('counted', 'subject')->all());

        $card = $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()->json('data.0');
        $this->assertSame($same, array_intersect_key($card['subjects'][0], $same));
        $this->assertSame('warning', $card['subjects'][0]['alert']['key']);
        $this->assertSame(['Accounting' => true, 'Law' => false], collect($card['before_transfer'])->pluck('counted', 'subject')->all());

        $grade = $this->getJson("/api/attendance/classes/{$new->id}/grades")->assertOk()->json('data.students.0');
        $this->assertSame($same, array_intersect_key($grade, $same));
        $this->assertSame('warning', $grade['alert']['key']);

        // The Excel sheet says why its alert is higher than its own U and E.
        $file = $this->get("/api/attendance/classes/{$new->id}/export")->assertOk()->baseResponse->getFile()->getPathname();
        $text = '';
        $zip = new \ZipArchive;
        $zip->open($file);
        for ($i = 0; $i < $zip->numFiles; $i++) {
            $text .= str_ends_with($zip->getNameIndex($i), '.xml') ? $zip->getFromIndex($i) : '';
        }
        $this->assertStringContainsString('Warning · Includes 4 absences at the old campus', $text);

        // The old class itself does not change.
        $this->assertSame(0, collect($this->getJson("/api/attendance/classes/{$old->id}")->json('data.students'))->count());
    }

    public function test_the_student_sees_the_added_absences_at_every_scan(): void
    {
        $student = $this->student();
        $old = $this->attendanceClass($this->smc);
        $new = $this->attendanceClass($this->tk);
        $this->attended($old, $student, array_fill_keys(['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-07', '2026-12-08'], 'unexcused'));
        $this->transfer($student, ['moved_on' => '2026-12-15', 'class_ids' => [$new->id]]);

        $session = $this->postJson("/api/attendance/classes/{$new->id}/sessions")->assertOk()->json('data.id');
        parse_str((string) parse_url($this->getJson("/api/attendance/sessions/{$session}/qr")->assertOk()->json('data.url'), PHP_URL_QUERY), $query);
        $scan = ['session' => DB::table('attendance_sessions')->where('id', $session)->value('code'), 'token' => $query['t']];
        $phone = $this->postJson('/api/public/attendance/sign-in', ['student_code' => $student->student_code, ...$scan])->assertOk()->json('data.token');

        $this->withHeaders(['Authorization' => "Bearer {$phone}"])->postJson('/api/public/attendance/scan', $scan)->assertOk()
            ->assertJsonPath('data.totals.unexcused', 0)->assertJsonPath('data.absences', 6)->assertJsonPath('data.alert.key', 'warning');
    }

    public function test_the_report_card_works_before_the_student_has_a_new_class(): void
    {
        $student = $this->student();
        $old = $this->attendanceClass($this->smc);
        $this->attended($old, $student, ['2026-12-07' => 'present']);
        $this->transfer($student);

        $this->getJson("/api/attendance/report-cards?student_code={$student->student_code}")->assertOk()
            ->assertJsonCount(0, 'data.0.subjects')->assertJsonCount(1, 'data.0.before_transfer');
    }

    public function test_the_old_lecturer_cannot_change_marks_after_the_move_but_the_office_can(): void
    {
        $lecturer = Lecturer::create(['code' => 'L900', 'name_en' => 'SOK DARA', 'is_active' => true]);
        app(LecturerAccounts::class)->create($lecturer);
        $student = $this->student();
        $old = $this->attendanceClass($this->smc, ['lecturer_id' => $lecturer->id]);
        $this->attended($old, $student, ['2026-12-07' => 'unexcused']);
        $url = "/api/attendance/sessions/{$old->sessions()->value('id')}/students/{$student->id}";
        $user = User::findOrFail($lecturer->refresh()->user_id);

        $this->actingAs($user)->putJson($url, ['status' => 'late'])->assertOk();
        $this->transfer($student);
        $this->actingAs($user)->putJson($url, ['status' => 'present'])->assertForbidden();
        $this->actingAs($this->admin)->putJson($url, ['status' => 'present'])->assertOk();
    }

    public function test_undo_puts_everything_back(): void
    {
        $student = $this->student('unpaid');
        $old = $this->attendanceClass($this->smc);
        $new = $this->attendanceClass($this->tk);
        $this->attended($old, $student, ['2026-12-07' => 'present']);
        $id = $this->transfer($student, ['class_ids' => [$new->id]]);

        $this->deleteJson("/api/campus-transfers/{$id}")->assertNoContent();

        $student->refresh();
        $this->assertSame([$this->smc->id, $this->morning->id], [$student->campus_id, $student->shift_id]);
        $this->assertSame('unpaid', $student->termRecords()->where('semester', 2)->value('status'));
        $this->assertSame([$student->id], $old->students()->pluck('students.id')->all());
        $this->assertSame(0, $new->everyStudent()->count());
        $this->saveMonth('2026-12');
        $this->getJson("/api/monthly-report?campus_id={$this->smc->id}")->assertJsonPath('months.0.values.drop', 0)->assertJsonPath('months.0.values.active', 1);
    }

    public function test_only_the_latest_transfer_of_the_same_semester_can_be_undone(): void
    {
        $student = $this->student();
        $first = $this->transfer($student);
        $back = $this->transfer($student, ['to_campus_id' => $this->smc->id]);

        // Back at SMC: SMC has them as Move In, and TK is now the campus they left.
        $this->saveMonth('2026-12');
        $campus = collect($this->getJson('/api/monthly-report')->json('campuses'))->keyBy('label')->map(fn ($c) => $c['months']['2026-12']);
        $this->assertSame([1, 1, 0], [$campus['Test SMC']['total'], $campus['Test SMC']['campus_move_in'], $campus['Test SMC']['drop']]);
        $this->assertSame([1, 1], [$campus['Test TK']['total'], $campus['Test TK']['campus_move_out']]);

        $this->deleteJson("/api/campus-transfers/{$first}")->assertJsonValidationErrors('transfer');
        $student->termRecords()->create(['year_level' => 2, 'semester' => 1, 'status' => 'unpaid']);
        $this->deleteJson("/api/campus-transfers/{$back}")->assertJsonValidationErrors('transfer');
    }

    public function test_a_student_who_moved_out_waits_and_is_active_nowhere(): void
    {
        $student = $this->student();
        $this->student();
        $old = $this->attendanceClass($this->smc);
        $this->attended($old, $student, ['2026-12-07' => 'unexcused']);
        $this->moveOut($student);

        $student->refresh();
        $this->assertSame([$this->smc->id, $this->morning->id], [$student->campus_id, $student->shift_id]);
        $this->assertSame('campus_move_out', $student->termRecords()->where('semester', 2)->value('status'));
        $this->assertSame([], $old->students()->pluck('students.id')->all());
        $this->getJson("/api/students/{$student->id}")->assertOk()
            ->assertJsonPath('data.term_campuses.'.$student->termRecords()->where('semester', 2)->value('id'), ['campus' => 'T-SMC', 'from' => null]);

        $this->saveMonth('2026-12');
        $this->getJson('/api/monthly-report')->assertJsonPath('months.0.values.active', 1)->assertJsonPath('months.0.values.campus_move_out', 1)->assertJsonPath('months.0.values.total', 2);
        $campus = $this->campusFigures('2026-12');
        $this->assertSame([1, 1], [$campus['Test SMC']['active'], $campus['Test SMC']['campus_move_out']]);
        $this->assertSame(0, $campus['Test TK']['total'] ?? 0);

        // Already waiting: not a second time.
        $this->postJson('/api/campus-transfers', $this->payload($student))->assertJsonValidationErrors('student_id');
        $this->getJson("/api/campus-transfers/student/{$student->id}")->assertOk()->assertJsonPath('data.problem', fn ($p) => str_contains($p, 'waiting to register'));
    }

    public function test_registering_the_waiting_student_completes_the_move(): void
    {
        $student = $this->student();
        $old = $this->attendanceClass($this->smc);
        $new = $this->attendanceClass($this->tk);
        $this->attended($old, $student, ['2026-12-07' => 'unexcused']);
        $id = $this->moveOut($student);
        $this->saveMonth('2026-11');

        $this->getJson("/api/campus-transfers/{$id}/registration?to_campus_id={$this->tk->id}")->assertOk()
            ->assertJsonPath('data.problem', null)->assertJsonPath('data.joining.0.id', $new->id)
            ->assertJsonPath('data.semesters.0', ['year_level' => 1, 'semester' => 2])->assertJsonPath('data.semesters.1', ['year_level' => 2, 'semester' => 1]);
        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['class_ids' => [$new->id]]))->assertOk()
            ->assertJsonPath('data.state', 'completed')->assertJsonPath('data.registered_on', '2026-12-21')->assertJsonPath('data.registered_by', $this->admin->name);

        $student->refresh();
        $this->assertSame([$this->tk->id, $this->evening->id], [$student->campus_id, $student->shift_id]);
        $this->assertSame(['active', 'campus_move_in'], $student->termRecords()->orderBy('semester')->pluck('status')->all());
        $this->getJson("/api/attendance/classes/{$new->id}")->assertOk()
            ->assertJsonPath('data.students.0.absences_before', 1)->assertJsonPath('data.students.0.moved_from.campus', 'Test SMC');

        // The month saved while they waited stays Move Out; the next one has them active at TK, once.
        $this->saveMonth('2026-12');
        $this->getJson('/api/monthly-report')->assertJsonPath('months.0.values.campus_move_out', 1)->assertJsonPath('months.0.values.active', 0)
            ->assertJsonPath('months.1.values.active', 1)->assertJsonPath('months.1.values.total', 1)->assertJsonPath('months.1.values.drop', 0);
        $campus = $this->campusFigures('2026-12');
        $this->assertSame([0, 1], [$campus['Test SMC']['active'], $campus['Test SMC']['campus_move_out']]);
        $this->assertSame([1, 1], [$campus['Test TK']['active'], $campus['Test TK']['campus_move_in']]);

        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload())->assertJsonValidationErrors('transfer'); // pressed twice
    }

    public function test_the_student_may_register_at_another_campus_than_they_said(): void
    {
        $tsp = Campus::create(['code' => 'T-TSP', 'name_en' => 'Test TSP']);
        $student = $this->student();
        $id = $this->moveOut($student);

        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['to_campus_id' => $this->smc->id]))->assertJsonValidationErrors('to_campus_id');
        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['to_campus_id' => $tsp->id]))->assertOk()
            ->assertJsonPath('data.to_campus.name_en', 'Test TSP')->assertJsonPath('data.planned_campus.name_en', 'Test TK');
        $this->assertSame($tsp->id, $student->refresh()->campus_id);
    }

    public function test_registering_in_a_later_semester_keeps_the_left_one_as_move_out(): void
    {
        $student = $this->student();
        $id = $this->moveOut($student);

        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['year_level' => 1, 'semester' => 1]))->assertJsonValidationErrors('semester');
        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['year_level' => 2, 'semester' => 1, 'to_status' => 'unpaid']))->assertOk();

        $student->refresh();
        $this->assertSame([2, 1, $this->tk->id], [$student->current_year_level, $student->current_semester, $student->campus_id]);
        $terms = $student->termRecords()->orderBy('year_level')->orderBy('semester')->get();
        $this->assertSame(['active', 'campus_move_out', 'unpaid'], $terms->pluck('status')->all());
        $this->getJson("/api/students/{$student->id}")->assertOk()
            ->assertJsonPath("data.term_campuses.{$terms[1]->id}", ['campus' => 'T-SMC', 'from' => null])
            ->assertJsonPath("data.term_campuses.{$terms[2]->id}", ['campus' => 'T-TK', 'from' => 'T-SMC']);

        // Undo: the later semester goes away and the student waits again. Done by TK staff, who no longer see the student after it.
        $this->actingAs($this->userWith(['campus-transfers.view', 'campus-transfers.delete'], $this->tk))->deleteJson("/api/campus-transfers/{$id}/registration")
            ->assertOk()->assertJsonPath('data.state', 'waiting');
        $student->refresh();
        $this->assertSame([1, 2, $this->smc->id], [$student->current_year_level, $student->current_semester, $student->campus_id]);
        $this->assertSame(['active', 'campus_move_out'], $student->termRecords()->orderBy('semester')->pluck('status')->all());
    }

    public function test_undoing_the_registration_and_then_the_move_out(): void
    {
        $student = $this->student('unpaid');
        $old = $this->attendanceClass($this->smc);
        $new = $this->attendanceClass($this->tk);
        $this->attended($old, $student, ['2026-12-07' => 'present']);
        $id = $this->moveOut($student);
        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['to_status' => 'unpaid', 'class_ids' => [$new->id]]))->assertOk();

        // One step at a time: the whole transfer cannot be thrown away while the student is registered.
        $this->deleteJson("/api/campus-transfers/{$id}")->assertJsonValidationErrors('transfer');
        $this->deleteJson("/api/campus-transfers/{$id}/registration")->assertOk()->assertJsonPath('data.state', 'waiting')->assertJsonPath('data.registered_on', null);
        $this->assertSame('campus_move_out', $student->termRecords()->where('semester', 2)->value('status'));
        $this->assertSame([0, 0], [$new->everyStudent()->count(), $old->students()->count()]);
        $this->deleteJson("/api/campus-transfers/{$id}/registration")->assertJsonValidationErrors('transfer'); // pressed twice: still waiting

        $this->deleteJson("/api/campus-transfers/{$id}")->assertNoContent();
        $student->refresh();
        $this->assertSame([$this->smc->id, $this->morning->id], [$student->campus_id, $student->shift_id]);
        $this->assertSame('unpaid', $student->termRecords()->where('semester', 2)->value('status'));
        $this->assertSame([$student->id], $old->students()->pluck('students.id')->all());
        $this->assertSame(0, CampusTransfer::count());
    }

    public function test_a_status_changed_by_hand_while_waiting_is_kept(): void
    {
        $student = $this->student();
        $old = $this->attendanceClass($this->smc);
        $this->attended($old, $student, ['2026-12-07' => 'present']);
        $id = $this->moveOut($student);
        $student->termRecords()->where('semester', 2)->first()->update(['status' => 'dropout']);

        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload())->assertJsonValidationErrors('transfer');
        $this->deleteJson("/api/campus-transfers/{$id}")->assertNoContent();
        $this->assertSame('dropout', $student->termRecords()->where('semester', 2)->value('status'));
        $this->assertSame(0, $old->students()->count());
    }

    public function test_a_deleted_waiting_student_can_be_taken_off_the_list(): void
    {
        $student = $this->student();
        $id = $this->moveOut($student);
        $student->delete();

        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload())->assertJsonValidationErrors('transfer');
        $this->deleteJson("/api/campus-transfers/{$id}")->assertNoContent();
    }

    public function test_a_student_set_to_move_out_by_hand_can_still_be_recorded(): void
    {
        $student = $this->student('campus_move_out');
        $this->transfer($student);
        $this->assertSame([$this->tk->id, 'campus_move_in'], [$student->refresh()->campus_id, $student->termRecords()->where('semester', 2)->value('status')]);
    }

    public function test_each_campus_does_its_own_step(): void
    {
        $keys = ['campus-transfers.view', 'campus-transfers.create', 'campus-transfers.delete'];
        [$smc, $tk] = [$this->userWith($keys, $this->smc), $this->userWith($keys, $this->tk)];
        $student = $this->student();

        // SMC moves the student out to a campus it does not have, but cannot register them there.
        $id = $this->actingAs($smc)->postJson('/api/campus-transfers', ['step' => 'move_out', 'student_id' => $student->id, 'to_campus_id' => $this->tk->id, 'moved_on' => '2026-12-15', 'reason' => 'Moved house'])
            ->assertCreated()->assertJsonPath('data.can_register', false)->assertJsonPath('data.can_undo', true)->json('data.id');
        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload())->assertJsonValidationErrors('to_campus_id');
        $this->getJson('/api/campus-transfers')->assertOk()->assertJsonPath('campuses', fn ($all) => collect($all)->pluck('own', 'code')->only(['T-SMC', 'T-TK'])->all() === ['T-SMC' => true, 'T-TK' => false]);

        // TK sees them waiting and registers them, but cannot cancel what SMC did.
        $this->actingAs($tk)->getJson('/api/campus-transfers?state=waiting')->assertOk()->assertJsonPath('data.0.can_register', true)->assertJsonPath('data.0.can_undo', false)->assertJsonPath('data.0.days_waiting', 6);
        $this->deleteJson("/api/campus-transfers/{$id}")->assertForbidden();
        $this->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload())->assertOk()->assertJsonPath('data.can_undo', true);
        $this->actingAs($smc)->deleteJson("/api/campus-transfers/{$id}/registration")->assertForbidden();

        // A third campus sees none of it, and the permission is needed for every step.
        $third = Campus::create(['code' => 'T-3', 'name_en' => 'Third']);
        $this->actingAs($this->userWith($keys, $third))->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload(['to_campus_id' => $third->id]))->assertNotFound();
        $this->actingAs($this->userWith(['campus-transfers.view']))->postJson("/api/campus-transfers/{$id}/register", $this->registerPayload())->assertForbidden();
        $this->deleteJson("/api/campus-transfers/{$id}/registration")->assertForbidden();
        $this->getJson("/api/campus-transfers/{$id}/registration")->assertForbidden();
    }

    public function test_registration_date_and_the_waiting_list(): void
    {
        $late = $this->moveOut($this->student(), ['moved_on' => '2026-12-18']);
        $long = $this->moveOut($this->student(), ['moved_on' => '2026-12-01']);
        $this->transfer($this->student());

        $this->postJson("/api/campus-transfers/{$late}/register", $this->registerPayload(['registered_on' => '2026-12-17']))->assertJsonValidationErrors('registered_on');
        $this->postJson("/api/campus-transfers/{$late}/register", $this->registerPayload(['registered_on' => '2026-12-22']))->assertJsonValidationErrors('registered_on');

        $waiting = $this->getJson('/api/campus-transfers?state=waiting')->assertOk()->assertJsonPath('counts', ['total' => 3, 'waiting' => 2, 'this_month' => 3])->json('data');
        $this->assertSame([$long, $late], array_column($waiting, 'id')); // the longest first
        $this->assertSame([20, 3], array_column($waiting, 'days_waiting'));
        $this->getJson('/api/campus-transfers?state=completed')->assertJsonCount(1, 'data')->assertJsonPath('data.0.days_waiting', null);
        $zip = new \ZipArchive;
        $zip->open($this->get('/api/campus-transfers/export?state=waiting')->assertOk()->assertDownload()->baseResponse->getFile()->getPathname());
        $text = implode('', array_map(fn ($i) => $zip->getFromIndex($i), range(0, $zip->numFiles - 1)));
        $this->assertStringContainsString('2026-12-21 09:00', $text); // Phnom Penh time, as on screen
        $this->assertStringNotContainsString('Completed', $text);
    }

    protected function tearDown(): void
    {
        CarbonImmutable::setTestNow();
        Carbon::setTestNow();
        parent::tearDown();
    }
}
