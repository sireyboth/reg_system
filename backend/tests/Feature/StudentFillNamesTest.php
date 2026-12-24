<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Student;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class StudentFillNamesTest extends TestCase
{
    use RefreshDatabase;

    private function parts(Student $s): array
    {
        return array_values($s->refresh()->only(['en_surname', 'en_given_name', 'kh_surname', 'kh_given_name']));
    }

    public function test_dry_run_changes_nothing(): void
    {
        $s = Student::factory()->create(['name_en' => 'Sok Dara', 'name_kh' => 'សុខ ដារ៉ា']);

        $this->artisan('students:fill-names --dry-run')->assertSuccessful();

        $this->assertSame([null, null, null, null], $this->parts($s));
    }

    public function test_fills_two_word_names_in_both_languages_without_logging(): void
    {
        $s = Student::factory()->create(['name_en' => 'Sok Dara', 'name_kh' => 'សុខ ដារ៉ា']);
        $other = Student::factory()->create(['name_en' => 'Keo Lina', 'name_kh' => 'កែវ លីណា']);
        $logs = ActivityLog::count();

        $this->artisan('students:fill-names')->assertSuccessful();

        $this->assertSame(['Sok', 'Dara', 'សុខ', 'ដារ៉ា'], $this->parts($s));
        $this->assertSame(['Keo', 'Lina', 'កែវ', 'លីណា'], $this->parts($other));
        $this->assertSame('Sok Dara', $s->name_en);
        $this->assertSame($logs, ActivityLog::count());
    }

    public function test_names_already_typed_are_kept(): void
    {
        $typed = Student::factory()->create(['name_en' => 'Sok Dara', 'name_kh' => 'សុខ', 'en_surname' => 'Keo']);
        $old = Student::factory()->create(['name_en' => 'Sok Dara', 'name_kh' => 'សុខ', 'surname' => 'Chan']);

        $this->artisan('students:fill-names --include-long')->assertSuccessful();

        $this->assertSame(['Keo', null, null, null], $this->parts($typed));
        $this->assertSame([null, null, null, null], $this->parts($old));
    }

    public function test_long_names_wait_for_the_option_and_deleted_students_are_skipped(): void
    {
        $long = Student::factory()->create(['name_en' => 'Sok Dara Vann', 'name_kh' => 'សុខ']);
        $deleted = Student::factory()->create(['name_en' => 'Keo Lina', 'name_kh' => 'សុខ']);
        $deleted->delete();

        $this->artisan('students:fill-names')->assertSuccessful();
        $this->assertSame([null, null, null, null], $this->parts($long));

        $this->artisan('students:fill-names --include-long')->assertSuccessful();
        $this->assertSame(['Sok', 'Dara Vann', null, null], $this->parts($long));
        $this->assertNull(Student::withTrashed()->find($deleted->id)->en_surname);
    }
}
