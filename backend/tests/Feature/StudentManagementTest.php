<?php

namespace Tests\Feature;

use App\Models\AcademicYear;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StudentManagementTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Major $major;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $this->major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        Campus::create(['code' => 'MAIN', 'name_en' => 'Main Campus']);
        Batch::create(['code' => 'G12', 'name_en' => 'Generation 12']);
        Intake::create(['code' => 'OCT26', 'name_en' => 'October 2026']);
    }

    /** Only the required fields. */
    private function payload(array $overrides = []): array
    {
        return [
            'student_code' => 'ST0001',
            'batch_id' => Batch::first()->id,
            'name_kh' => 'សុខ ដារ៉ា',
            'name_en' => 'Sok Dara',
            'gender' => 'M',
            'date_of_birth' => '2005-04-12',
            'degree_type_id' => DegreeType::where('code', 'BACH')->value('id'),
            'shift_id' => Shift::where('code', 'MOR')->value('id'),
            'major_id' => $this->major->id,
            'campus_id' => Campus::first()->id,
            'intake_id' => Intake::first()->id,
            'status' => 'new',
            'registered_at' => '2026-10-01',
            ...$overrides,
        ];
    }

    public function test_staff_without_permission_cannot_use_student_endpoints(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();

        $this->actingAs($staff)->getJson('/api/students')->assertForbidden();
        $this->actingAs($staff)->postJson('/api/students', $this->payload())->assertForbidden();
        $this->actingAs($staff)->getJson('/api/setup/majors')->assertForbidden();
    }

    public function test_student_can_be_created_with_only_required_fields(): void
    {
        $response = $this->actingAs($this->admin)->postJson('/api/students', $this->payload())
            ->assertCreated()
            ->assertJsonPath('data.student_code', 'ST0001')
            ->assertJsonPath('data.faculty.name_en', 'Science')
            ->assertJsonPath('data.term_records', [])
            ->assertJsonPath('data.status_histories.0.to_status', 'new');

        $this->assertIsInt($response->json('data.age'));
    }

    public function test_required_fields_are_validated(): void
    {
        $this->actingAs($this->admin)->postJson('/api/students', [])
            ->assertUnprocessable()
            ->assertJsonValidationErrors([
                'student_code', 'batch_id', 'name_kh', 'name_en', 'gender', 'date_of_birth', 'degree_type_id',
                'shift_id', 'major_id', 'campus_id', 'intake_id', 'status', 'registered_at',
            ]);

    }

    public function test_same_id_major_and_batch_cannot_be_registered_twice(): void
    {
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload())->assertCreated();

        $message = $this->actingAs($this->admin)->postJson('/api/students', $this->payload())
            ->assertUnprocessable()->assertJsonValidationErrors('student_code')
            ->json('errors.student_code.0');
        $this->assertStringContainsString('ST0001', $message);
        $this->assertStringContainsString('"Computer Science"', $message);
        $this->assertStringContainsString('batch G12', $message);

        // The Status column (New / Old) does not decide duplicates: same ID + major + batch is still refused.
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['status' => 'old']))
            ->assertUnprocessable()->assertJsonValidationErrors('student_code');

        // Same ID in another major is allowed (one person, two majors) ...
        $other = Major::create(['code' => 'EN', 'name_en' => 'English', 'faculty_id' => $this->major->faculty_id]);
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['major_id' => $other->id]))->assertCreated();
        // ... and so is the same major in another batch (left one batch, came back in a later one).
        $later = Batch::create(['code' => 'G13', 'name_en' => 'Generation 13']);
        $id = $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['batch_id' => $later->id]))->assertCreated()->json('data.id');

        // Editing a registration into a clash is refused too; editing it in place is fine.
        $this->actingAs($this->admin)->putJson("/api/students/{$id}", $this->payload(['batch_id' => Batch::where('code', 'G12')->value('id')]))
            ->assertUnprocessable()->assertJsonValidationErrors('student_code');
        $this->actingAs($this->admin)->putJson("/api/students/{$id}", $this->payload(['batch_id' => $later->id, 'status' => 'old', 'phone' => '012']))->assertOk();

        // A deleted registration still holds its slot until restored.
        $this->actingAs($this->admin)->deleteJson("/api/students/{$id}")->assertOk();
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['batch_id' => $later->id]))
            ->assertUnprocessable()->assertJsonValidationErrors('student_code');
        $this->actingAs($this->admin)->postJson("/api/students/{$id}/restore")->assertOk();
    }

    public function test_optional_sections_are_saved_and_cleared(): void
    {
        $paid = LookupOption::where('type', 'paid_from_acc')->where('code', 'semester')->firstOrFail();
        $absent = LookupOption::where('type', 'absent')->firstOrFail();

        $id = $this->actingAs($this->admin)->postJson('/api/students', $this->payload([
            'phone' => '012345678',
            'father_phone' => '011111111',
            'paid_option_id' => $paid->id,
            'account_approval_option_id' => LookupOption::where('type', 'account_approval')->where('code', 'approved')->value('id'),
            'account_approved_at' => '2026-11-15',
            'previous_education' => ['high_school' => 'Sisowath High School', 'exam_result' => 'pass', 'grade' => 'B', 'exam_year' => 2024],
            'transfer' => ['from_school' => 'Other University', 'old_major' => 'Physics', 'entry_year_level' => 2, 'entry_semester' => 1],
        ]))->assertCreated()
            ->assertJsonPath('data.paid_from_acc.name_en', 'Semester')
            ->assertJsonPath('data.account_approval.name_en', 'Approved')
            ->assertJsonPath('data.account_approved_at', '2026-11-15')
            ->assertJsonPath('data.previous_education.grade', 'B')
            ->assertJsonPath('data.transfer.old_major', 'Physics')
            ->json('data.id');

        // The Absent field only accepts an Absent option, not a PAID option.
        $this->actingAs($this->admin)->putJson("/api/students/{$id}", $this->payload(['absent_option_id' => $paid->id]))
            ->assertUnprocessable()->assertJsonValidationErrors('absent_option_id');

        $this->actingAs($this->admin)->putJson("/api/students/{$id}", $this->payload([
            'absent_option_id' => $absent->id,
            'transfer' => ['from_school' => null, 'old_major' => ''],
        ]))->assertOk()
            ->assertJsonPath('data.transfer', null)
            ->assertJsonPath('data.previous_education.grade', 'B');
    }

    public function test_status_change_is_recorded_in_history_and_activity_log(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/students', $this->payload())->json('data.id');

        $this->actingAs($this->admin)->putJson("/api/students/{$id}", $this->payload([
            'status' => 'old',
            'status_reason' => 'Unpaid fees',
            'status_effective_date' => '2027-01-15',
        ]))->assertOk()
            ->assertJsonPath('data.status_histories.0.from_status', 'new')
            ->assertJsonPath('data.status_histories.0.to_status', 'old')
            ->assertJsonPath('data.status_histories.0.reason', 'Unpaid fees');

        $this->actingAs($this->admin)->getJson("/api/students/{$id}/activity")
            ->assertOk()
            ->assertJsonPath('data.0.event', 'updated')
            ->assertJsonPath('data.0.old.status', 'new')
            ->assertJsonPath('data.0.new.status', 'old')
            ->assertJsonPath('data.0.causer', $this->admin->name);
    }

    public function test_term_records_keep_history_and_move_current_placement(): void
    {
        $year1 = AcademicYear::create(['code' => '2026-2027', 'name_en' => '2026-2027']);
        $year2 = AcademicYear::create(['code' => '2027-2028', 'name_en' => '2027-2028']);

        $id = $this->actingAs($this->admin)->postJson('/api/students', $this->payload([
            'year_level' => 1, 'semester' => 1, 'academic_year_id' => $year1->id,
        ]))->assertCreated()->assertJsonPath('data.current_term', 'Y1S1')->json('data.id');

        $this->actingAs($this->admin)->postJson("/api/students/{$id}/term-records", [
            'year_level' => 1, 'semester' => 2, 'academic_year_id' => $year1->id, 'status' => 'active',
        ])->assertCreated()->assertJsonPath('data.label', 'Y1S2');

        // Same semester of the same academic year twice is refused.
        $this->actingAs($this->admin)->postJson("/api/students/{$id}/term-records", [
            'year_level' => 1, 'semester' => 2, 'academic_year_id' => $year1->id, 'status' => 'active',
        ])->assertUnprocessable()->assertJsonValidationErrors('semester');

        $y2 = $this->actingAs($this->admin)->postJson("/api/students/{$id}/term-records", [
            'year_level' => 2, 'semester' => 1, 'academic_year_id' => $year2->id, 'status' => 'active',
        ])->assertCreated()->json('data.id');

        $this->assertSame([2, 1], [Student::find($id)->current_year_level, Student::find($id)->current_semester]);

        $this->actingAs($this->admin)->getJson("/api/students/{$id}")
            ->assertJsonPath('data.current_term', 'Y2S1')
            ->assertJsonCount(3, 'data.term_records')
            ->assertJsonPath('data.term_records.0.label', 'Y1S1');

        // Removing the latest record moves the student back.
        $this->actingAs($this->admin)->deleteJson("/api/students/{$id}/term-records/{$y2}")->assertOk();
        $this->assertSame(2, Student::find($id)->current_semester);
    }

    public function test_term_record_of_another_student_cannot_be_reached(): void
    {
        $a = $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['year_level' => 1, 'semester' => 1]))->json('data');
        $b = $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['student_code' => 'ST0002']))->json('data.id');

        $this->actingAs($this->admin)
            ->deleteJson("/api/students/{$b}/term-records/{$a['term_records'][0]['id']}")
            ->assertNotFound();
    }

    public function test_list_filters_and_search(): void
    {
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['year_level' => 1, 'semester' => 1]));
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload([
            'student_code' => 'ST0002', 'name_en' => 'Chan Sophea', 'gender' => 'F', 'status' => 'old',
        ]));

        $this->actingAs($this->admin)->getJson('/api/students')->assertOk()->assertJsonPath('meta.total', 2);
        $this->actingAs($this->admin)->getJson('/api/students?search=sophea')->assertJsonPath('data.0.student_code', 'ST0002');
        $this->actingAs($this->admin)->getJson('/api/students?gender=F')->assertJsonPath('meta.total', 1);
        $this->actingAs($this->admin)->getJson('/api/students?year_level=1&semester=1')->assertJsonPath('meta.total', 1);
        $this->actingAs($this->admin)->getJson('/api/students?faculty_id='.$this->major->faculty_id)->assertJsonPath('meta.total', 2);
    }

    public function test_scholarships_can_be_added(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/students', $this->payload())->json('data.id');

        $this->actingAs($this->admin)->postJson("/api/students/{$id}/scholarships", [
            'source' => 'samdech', 'year_level' => 1, 'semester' => 1, 'approved_at' => '2026-10-05',
        ])->assertCreated()->assertJsonPath('data.source', 'samdech');

        $this->actingAs($this->admin)->getJson("/api/students/{$id}")->assertJsonCount(1, 'data.scholarships');
    }

    public function test_deleted_student_is_soft_deleted(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/students', $this->payload())->json('data.id');

        $this->actingAs($this->admin)->deleteJson("/api/students/{$id}")->assertOk();
        $this->actingAs($this->admin)->getJson("/api/students/{$id}")->assertNotFound();
        $this->assertSoftDeleted('students', ['id' => $id]);
    }

    public function test_setup_lists_crud_and_in_use_protection(): void
    {
        $this->actingAs($this->admin)->postJson('/api/setup/majors', ['name_en' => 'Accounting'])
            ->assertUnprocessable()->assertJsonValidationErrors('faculty_id');

        $this->actingAs($this->admin)->postJson('/api/setup/majors', ['code' => 'ACC', 'name_en' => 'Accounting', 'faculty_id' => $this->major->faculty_id])
            ->assertCreated();
        $this->actingAs($this->admin)->getJson('/api/setup/majors')->assertOk()->assertJsonCount(2, 'data');
        $this->actingAs($this->admin)->getJson('/api/setup/unknown')->assertNotFound();

        // A major used by a student cannot be deleted.
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload())->assertCreated();
        $this->actingAs($this->admin)->deleteJson("/api/setup/majors/{$this->major->id}")->assertUnprocessable();

        // Only one current academic year.
        $a = $this->actingAs($this->admin)->postJson('/api/setup/academic-years', ['name_en' => '2026-2027', 'is_current' => true])->json('data.id');
        $this->actingAs($this->admin)->postJson('/api/setup/academic-years', ['name_en' => '2027-2028', 'is_current' => true])->assertCreated();
        $this->assertFalse(AcademicYear::find($a)->is_current);

        // Academic years are entered and returned as years only.
        $year = $this->actingAs($this->admin)->postJson('/api/setup/academic-years', ['name_en' => '2028-2029', 'start_year' => '2028', 'end_year' => '2029'])
            ->assertCreated()->assertJsonPath('data.start_year', 2028)->assertJsonPath('data.end_year', 2029)->assertJsonMissingPath('data.start_date')->json('data.id');
        $this->assertSame(['2028-10-01', '2029-09-30'], [AcademicYear::find($year)->start_date->toDateString(), AcademicYear::find($year)->end_date->toDateString()]);
        $this->actingAs($this->admin)->postJson('/api/setup/academic-years', ['name_en' => 'x', 'start_year' => 2029, 'end_year' => 2028])
            ->assertUnprocessable()->assertJsonValidationErrors('end_year');
        // Saving the same years keeps the stored month.
        AcademicYear::find($year)->update(['start_date' => '2028-11-15']);
        $this->actingAs($this->admin)->putJson("/api/setup/academic-years/{$year}", ['name_en' => '2028-2029', 'start_year' => 2028, 'end_year' => null])
            ->assertOk()->assertJsonPath('data.end_year', null);
        $this->assertSame('2028-11-15', AcademicYear::find($year)->start_date->toDateString());

        $this->actingAs($this->admin)->postJson('/api/setup/options', ['type' => 'paid_from_acc', 'code' => 'semester2', 'name_en' => 'Semester'])
            ->assertUnprocessable()->assertJsonValidationErrors('name_en');
        $this->actingAs($this->admin)->postJson('/api/setup/options', ['type' => 'student_status', 'code' => 'transfer', 'name_en' => 'Transfer'])
            ->assertCreated();
        // A status in use cannot be deleted (records store its code).
        $newStatus = LookupOption::where('type', 'student_status')->where('code', 'new')->firstOrFail();
        $this->actingAs($this->admin)->deleteJson("/api/setup/options/{$newStatus->id}")->assertUnprocessable();
    }

    public function test_lookups_return_all_dropdowns(): void
    {
        $this->actingAs($this->admin)->getJson('/api/lookups')
            ->assertOk()
            ->assertJsonCount(4, 'degree_types')
            ->assertJsonCount(2, 'options.paid_from_acc')
            ->assertJsonPath('options.student_status.0.code', 'new')
            ->assertJsonPath('options.term_status.0.code', 'active')
            ->assertJsonPath('majors.0.faculty_id', $this->major->faculty_id);
    }

    public function test_bulk_status_change_logs_history(): void
    {
        $a = $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['student_code' => 'A1']))->json('data.id');
        $b = $this->postJson('/api/students', $this->payload(['student_code' => 'B1']))->json('data.id');

        // Status is not part of a registration's identity (ID + Major + Batch), so nothing is skipped.
        $this->postJson('/api/students/bulk/status', ['ids' => [$a, $b, 999999], 'status' => 'old', 'reason' => 'Year end'])
            ->assertOk()
            ->assertJsonPath('requested', 3)
            ->assertJsonPath('done', 2)
            ->assertJsonPath('not_found', 1)
            ->assertJsonCount(0, 'skipped');

        $this->getJson("/api/students/{$a}")
            ->assertJsonPath('data.status', 'old')
            ->assertJsonPath('data.status_histories.0.reason', 'Year end');
        $this->assertSame('old', Student::find($b)->status);

        $this->postJson('/api/students/bulk/status', ['ids' => [$a], 'status' => 'nope'])
            ->assertUnprocessable()->assertJsonValidationErrors('status');
    }

    public function test_bulk_delete_and_restore(): void
    {
        $ids = collect(['A1', 'B1', 'C1'])
            ->map(fn ($code) => $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['student_code' => $code]))->json('data.id'))
            ->all();

        $this->postJson('/api/students/bulk/delete', ['ids' => [$ids[0], $ids[1]]])->assertOk()->assertJsonPath('done', 2);
        $this->getJson('/api/students')->assertJsonPath('meta.total', 1);

        $this->postJson('/api/students/bulk/restore', ['ids' => [$ids[0], $ids[1]]])->assertOk()->assertJsonPath('done', 2);
        $this->getJson('/api/students')->assertJsonPath('meta.total', 3);

        // Export of only the ticked rows uses the same filter as the list.
        $this->getJson('/api/students?ids='.$ids[0].','.$ids[2])->assertJsonPath('meta.total', 2);
        $this->getJson('/api/students?ids=1;drop')->assertUnprocessable();

        $this->postJson('/api/students/bulk/delete', ['ids' => []])->assertUnprocessable();
    }

    public function test_students_clear_command_soft_then_permanent(): void
    {
        foreach (['A1', 'B1'] as $code) {
            $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['student_code' => $code, 'year_level' => 1, 'semester' => 1]))->assertCreated();
        }

        // Wrong confirmation word: nothing happens.
        $this->artisan('students:clear')->expectsQuestion('Type DELETE to continue', 'no')->assertExitCode(1);
        $this->assertSame(2, Student::count());

        $this->artisan('students:clear')->expectsQuestion('Type DELETE to continue', 'DELETE')->assertExitCode(0);
        $this->assertSame(0, Student::count());
        $this->assertSame(2, Student::onlyTrashed()->count());

        $this->artisan('students:clear --permanent --yes')->assertExitCode(0);
        $this->assertSame(0, Student::withTrashed()->count());
        $this->assertDatabaseCount('student_term_records', 0);
        $this->assertDatabaseCount('student_status_histories', 0);
    }

    public function test_students_delete_command_by_id(): void
    {
        foreach (['A1', 'B1', 'C1'] as $code) {
            $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['student_code' => $code, 'year_level' => 1, 'semester' => 1]))->assertCreated();
        }

        // Wrong confirmation word: nothing happens.
        $this->artisan('students:delete A1')->expectsQuestion('Type DELETE to continue', 'no')->assertExitCode(1);
        $this->assertSame(3, Student::count());

        // Soft delete two; an unknown ID is reported but does not stop the rest.
        $this->artisan('students:delete A1 B1 ZZ9 --yes')->assertExitCode(0);
        $this->assertSame(['C1'], Student::pluck('student_code')->all());
        $this->assertSame(2, Student::onlyTrashed()->count());

        // --permanent also finds the ones already in Deleted.
        $this->artisan('students:delete A1 --permanent --yes')->assertExitCode(0);
        $this->assertSame(['B1'], Student::onlyTrashed()->pluck('student_code')->all());
        $this->assertSame(1, Student::count());

        // Only unknown IDs: exit 1.
        $this->artisan('students:delete ZZ9 --yes')->assertExitCode(1);
    }

    public function test_campus_user_only_sees_and_edits_students_of_their_campus(): void
    {
        $main = Campus::first();
        $other = Campus::create(['code' => 'OTH', 'name_en' => 'Other Campus']);

        $this->actingAs($this->admin)->postJson('/api/students', $this->payload(['student_code' => 'A1']))->assertCreated();
        $theirs = $this->postJson('/api/students', $this->payload(['student_code' => 'B1', 'campus_id' => $other->id]))->assertCreated()->json('data.id');

        $limited = User::factory()->create(['is_active' => true]);
        $limited->roles()->sync($this->admin->roles->pluck('id')->all());
        $limited->campuses()->sync([$main->id]);
        $this->actingAs($limited);

        $this->getJson('/api/students')->assertOk()->assertJsonPath('meta.total', 1);
        $this->getJson("/api/students/{$theirs}")->assertNotFound();
        $this->putJson("/api/students/{$theirs}", $this->payload(['student_code' => 'B1', 'campus_id' => $main->id]))->assertNotFound();
        $this->deleteJson("/api/students/{$theirs}")->assertNotFound();

        // Cannot create a student in, or move a student to, another campus.
        $this->postJson('/api/students', $this->payload(['student_code' => 'C1', 'campus_id' => $other->id]))
            ->assertUnprocessable()->assertJsonValidationErrors('campus_id');

        // A user with no campus ticked still sees both.
        $this->actingAs($this->admin)->getJson('/api/students')->assertJsonPath('meta.total', 2);

        // The Campus filter narrows the list to one campus.
        $this->getJson("/api/students?campus_id={$other->id}")
            ->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.id', $theirs);
    }
}
