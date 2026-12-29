<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** php artisan students:restore: undo a batch deleted by mistake without bringing back its wrong copies. */
class RestoreStudentsCommandTest extends TestCase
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

    private function isActive(Student $student): bool
    {
        return Student::whereKey($student->id)->exists();
    }

    public function test_it_restores_only_ids_with_00_of_that_batch_and_logs_each_one(): void
    {
        $good = $this->student('0026712');
        $copy = $this->student('26712');
        $otherBatch = $this->student('0026713', batch: 'T23');

        $this->artisan('students:restore', ['batch' => 'T24', '--yes' => true])
            ->expectsOutputToContain('Restored 1 students.')->assertSuccessful();

        $this->assertTrue($this->isActive($good));
        $this->assertFalse($this->isActive($copy));
        $this->assertFalse($this->isActive($otherBatch));
        $this->assertSame(1, ActivityLog::where('event', 'restored')->where('record_id', $good->id)->count());
    }

    public function test_dry_run_and_a_wrong_confirmation_change_nothing(): void
    {
        $student = $this->student('0026712');

        $this->artisan('students:restore', ['batch' => 'T24', '--dry-run' => true])
            ->expectsOutputToContain('To restore: 1 students')->assertSuccessful();
        $this->artisan('students:restore', ['batch' => 'T24'])
            ->expectsQuestion('Type RESTORE to continue', 'no')->assertFailed();

        $this->assertFalse($this->isActive($student));
    }

    public function test_a_student_already_active_without_the_zeros_is_not_listed_twice(): void
    {
        $deleted = $this->student('0026712');
        $this->student('26712', null);

        $this->artisan('students:restore', ['batch' => 'T24', '--yes' => true])
            ->expectsOutputToContain('Nothing to restore.')->assertSuccessful();

        $this->assertFalse($this->isActive($deleted));
    }

    public function test_from_and_to_are_cambodia_time_and_include_the_last_minute(): void
    {
        $before = $this->student('0026711', '2026-12-28 07:59:59'); // 14:59:59 in Cambodia
        $inside = $this->student('0026712', '2026-12-28 08:00:30'); // 15:00:30
        $after = $this->student('0026713', '2026-12-28 08:01:00');  // 15:01:00

        $this->artisan('students:restore', ['batch' => 'T24', '--from' => '2026-12-28 15:00', '--to' => '2026-12-28 15:00', '--yes' => true])
            ->assertSuccessful();

        $this->assertFalse($this->isActive($before));
        $this->assertTrue($this->isActive($inside));
        $this->assertFalse($this->isActive($after));
    }

    public function test_an_unknown_batch_or_a_bad_date_is_refused(): void
    {
        $this->artisan('students:restore', ['batch' => 'NOPE', '--yes' => true])->assertFailed();
        $this->artisan('students:restore', ['batch' => 'T24', '--from' => 'not a date', '--yes' => true])->assertFailed();
    }
}
