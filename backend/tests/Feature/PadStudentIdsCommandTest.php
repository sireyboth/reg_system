<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** php artisan students:pad-ids: IDs that lost their 00 in Excel, and the duplicate records that made. */
class PadStudentIdsCommandTest extends TestCase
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
        Batch::create(['code' => 'T23', 'name_en' => 'Test 23']);
        Batch::create(['code' => 'T22', 'name_en' => 'Test 22']);
    }

    /** @param array<string, string> $terms "Y1S1" => status */
    private function student(string $code, array $terms = [], array $overrides = []): Student
    {
        $student = Student::create([
            'student_code' => $code, 'batch_id' => Batch::where('code', 'T23')->value('id'), 'name_kh' => 'សុខ ដារ៉ា', 'name_en' => 'SOK DARA',
            'gender' => 'M', 'shift_id' => Shift::value('id'), 'major_id' => $this->major->id,
            'campus_id' => Campus::where('code', 'MAINX')->value('id'), 'status' => 'new', ...$overrides,
        ]);
        foreach ($terms as $term => $status) {
            $student->termRecords()->create(['year_level' => (int) $term[1], 'semester' => (int) $term[3], 'status' => $status]);
        }

        return $student->fresh();
    }

    private function terms(Student $student): array
    {
        return $student->termRecords()->get()->mapWithKeys(fn ($t) => [$t->label() => $t->status])->all();
    }

    private function fix(): void
    {
        $this->artisan('students:pad-ids', ['--yes' => true])->assertSuccessful();
    }

    public function test_an_id_without_a_twin_only_gets_its_zeros(): void
    {
        $student = $this->student('25745', ['Y1S1' => 'retake_subject']);
        $this->student('0025745', ['Y1S1' => 'active'], ['batch_id' => Batch::where('code', 'T22')->value('id')]); // same person, other batch
        $oldStyle = $this->student('B17-0029', [], ['name_en' => 'OTHER', 'name_kh' => 'ផ្សេង']);

        $this->fix();

        $this->assertSame('0025745', $student->fresh()->student_code);
        $this->assertSame('B17-0029', $oldStyle->fresh()->student_code);
    }

    public function test_a_semester_only_the_short_record_has_is_copied_and_blank_details_are_filled(): void
    {
        $full = $this->student('0026662', ['Y2S1' => 'transferred'], ['phone' => '012000111']);
        $short = $this->student('26662', ['Y1S1' => 'retake_subject'], ['phone' => '099999999', 'father_phone' => '012333444', 'name_en' => 'Sok  Dara']);

        $this->fix();

        $full->refresh();
        $this->assertSame(['Y1S1' => 'retake_subject', 'Y2S1' => 'transferred'], $this->terms($full));
        $this->assertSame([2, 1], [$full->current_year_level, $full->current_semester]);
        $this->assertSame(['012000111', '012333444'], [$full->phone, $full->father_phone]);
        $this->assertSoftDeleted($short);
        $this->assertSame(['Y1S1' => 'retake_subject'], $this->terms($short), 'the deleted record keeps its own data');
    }

    public function test_a_retake_of_a_semester_already_studied_becomes_a_retake_line(): void
    {
        $full = $this->student('0025777', ['Y1S1' => 'active', 'Y2S1' => 'active']);
        $this->student('25777', ['Y1S1' => 'retake_subject'], ['note' => 'Principle Management']);

        $this->fix();

        $this->assertSame(['Y1S1' => 'active', 'Y2S1' => 'active'], $this->terms($full));
        $line = $full->retakes()->sole();
        $this->assertSame(['retake', 1, 1], [$line->type, $line->year_level, $line->semester]);
        $this->assertStringContainsString('Principle Management', $line->note);
    }

    public function test_unclear_students_are_left_alone(): void
    {
        $this->student('0011111', ['Y1S1' => 'active']);
        $conflict = $this->student('11111', ['Y1S1' => 'dropout']);
        $this->student('0022222', [], ['name_en' => 'CHAN BOPHA', 'name_kh' => 'ចាន់ បុប្ផា']);
        $otherPerson = $this->student('22222');
        $this->student('0033333');
        $linked = $this->student('33333');
        $linked->problems()->create(['note' => 'Waiting for a document']);
        $this->student('0044444')->delete();
        $fullDeleted = $this->student('44444');

        $this->artisan('students:pad-ids', ['--yes' => true])->expectsOutputToContain('To fix: 0 of 4 students')->assertSuccessful();

        foreach (['11111' => $conflict, '22222' => $otherPerson, '33333' => $linked, '44444' => $fullDeleted] as $code => $student) {
            $this->assertSame((string) $code, Student::find($student->id)?->student_code);
        }
    }

    public function test_the_preview_and_a_wrong_confirmation_change_nothing(): void
    {
        $student = $this->student('25745');

        $this->artisan('students:pad-ids', ['--dry-run' => true])->expectsOutputToContain('To fix: 1 of 1 students')->assertSuccessful();
        $this->artisan('students:pad-ids')->expectsQuestion('Type FIX to continue', 'no')->assertFailed();

        $this->assertSame('25745', $student->fresh()->student_code);
    }
}
