<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Facades\DB;
use Tests\TestCase;

/** php artisan students:purge-deleted: empty Deleted for good without touching active students. */
class PurgeDeletedStudentsCommandTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private Major $major;

    protected function setUp(): void
    {
        parent::setUp();

        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $this->major = Major::create(['code' => 'CSX', 'name_en' => 'Computer Science X', 'faculty_id' => $faculty->id]);
        Campus::create(['code' => 'MAINX', 'name_en' => 'Main Campus X']);
        Batch::create(['code' => 'T24', 'name_en' => 'Test 24']);
        Batch::create(['code' => 'T23', 'name_en' => 'Test 23']);
    }

    /** $deletedAt in UTC; null = active. */
    private function student(string $code, ?string $deletedAt = '2026-12-28 08:00:30', string $batch = 'T24'): Student
    {
        $student = Student::create([
            'student_code' => $code, 'batch_id' => Batch::where('code', $batch)->value('id'), 'name_kh' => 'សុខ', 'name_en' => "Student {$code}",
            'gender' => 'M', 'shift_id' => Shift::value('id'), 'major_id' => $this->major->id,
            'campus_id' => Campus::where('code', 'MAINX')->value('id'), 'status' => 'new',
        ]);
        if ($deletedAt) {
            $student->delete();
            Student::withTrashed()->whereKey($student->id)->toBase()->update(['deleted_at' => $deletedAt]);
        }

        return $student;
    }

    /** Student IDs still in the database, active or in Deleted. */
    private function left(): array
    {
        return Student::withTrashed()->orderBy('student_code')->pluck('student_code')->all();
    }

    public function test_it_removes_only_deleted_students_of_that_batch(): void
    {
        $this->student('0026711', null);
        $this->student('0026712');
        $this->student('26713');
        $this->student('0026714', batch: 'T23');

        $this->artisan('students:purge-deleted', ['batch' => 'T24', '--yes' => true])
            ->expectsOutputToContain('Permanently deleted 2 students')->assertSuccessful();

        $this->assertSame(['0026711', '0026714'], $this->left());
    }

    public function test_all_empties_every_batch_but_keeps_active_students(): void
    {
        $this->student('0026711', null);
        $this->student('0026712');
        $this->student('0026714', batch: 'T23');

        $this->artisan('students:purge-deleted', ['--all' => true, '--yes' => true])->assertSuccessful();

        $this->assertSame(['0026711'], $this->left());
    }

    public function test_dry_run_and_a_wrong_confirmation_change_nothing(): void
    {
        $this->student('0026712');

        $this->artisan('students:purge-deleted', ['batch' => 'T24', '--dry-run' => true])
            ->expectsOutputToContain('To delete PERMANENTLY: 1 students')->assertSuccessful();
        $this->artisan('students:purge-deleted', ['batch' => 'T24'])
            ->expectsQuestion('Type DELETE to continue', 'yes')->assertFailed();

        $this->assertSame(['0026712'], $this->left());
    }

    public function test_a_student_with_a_letter_or_a_campus_transfer_is_kept_and_does_not_stop_the_rest(): void
    {
        $letter = $this->student('0026711');
        $this->student('0026712');
        $moved = $this->student('0026713');
        DB::table('letters')->insert(['year' => 2026, 'number' => 9001, 'student_id' => $letter->id]);
        DB::table('campus_transfers')->insert([
            'student_id' => $moved->id, 'from_campus_id' => $moved->campus_id, 'to_campus_id' => $moved->campus_id,
            'year_level' => 1, 'semester' => 1, 'from_status' => 'active', 'to_status' => 'campus_move_in', 'moved_on' => '2026-12-28', 'reason' => 'Test',
        ]);

        $this->artisan('students:purge-deleted', ['batch' => 'T24', '--yes' => true])
            ->expectsOutputToContain('they have records that must stay: 2')->assertSuccessful();

        $this->assertSame(['0026711', '0026713'], $this->left());
    }

    public function test_from_and_to_are_cambodia_time_and_include_the_last_minute(): void
    {
        $this->student('0026711', '2026-12-28 07:59:59'); // 14:59:59 in Cambodia
        $this->student('0026712', '2026-12-28 08:00:30'); // 15:00:30
        $this->student('0026713', '2026-12-28 08:01:00'); // 15:01:00

        $this->artisan('students:purge-deleted', ['batch' => 'T24', '--from' => '2026-12-28 15:00', '--to' => '2026-12-28 15:00', '--yes' => true])
            ->assertSuccessful();

        $this->assertSame(['0026711', '0026713'], $this->left());
    }

    public function test_a_missing_or_unknown_batch_or_a_bad_date_is_refused(): void
    {
        $this->student('0026712');

        $this->artisan('students:purge-deleted', ['--yes' => true])->assertFailed();
        $this->artisan('students:purge-deleted', ['batch' => 'T24', '--all' => true, '--yes' => true])->assertFailed();
        $this->artisan('students:purge-deleted', ['batch' => 'NOPE', '--yes' => true])->assertFailed();
        $this->artisan('students:purge-deleted', ['batch' => 'T24', '--from' => 'not a date', '--yes' => true])->assertFailed();

        $this->assertSame(['0026712'], $this->left());
    }
}
