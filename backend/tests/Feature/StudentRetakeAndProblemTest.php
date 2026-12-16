<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Exam\ExamSubject;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;
use Tests\TestCase;

class StudentRetakeAndProblemTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $campusA;

    private Campus $campusB;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $this->campusA = Campus::create(['code' => 'A', 'name_en' => 'Campus A']);
        $this->campusB = Campus::create(['code' => 'B', 'name_en' => 'Campus B']);
        Batch::create(['code' => 'B23', 'name_en' => 'Batch 23']);
        Batch::create(['code' => 'B24', 'name_en' => 'Batch 24']);
        Intake::create(['code' => 'OCT26', 'name_en' => 'October 2026']);
    }

    private function student(string $code = '0022909', ?Campus $campus = null): Student
    {
        return Student::create([
            'student_code' => $code,
            'batch_id' => Batch::where('code', 'B23')->value('id'),
            'name_kh' => 'សុខ ដារ៉ា',
            'name_en' => 'Sok Dara',
            'gender' => 'M',
            'date_of_birth' => '2005-04-12',
            'degree_type_id' => DegreeType::where('code', 'BACH')->value('id'),
            'shift_id' => Shift::where('code', 'MOR')->value('id'),
            'major_id' => Major::first()->id,
            'campus_id' => ($campus ?? $this->campusA)->id,
            'intake_id' => Intake::first()->id,
            'status' => 'new',
            'registered_at' => '2026-10-01',
        ]);
    }

    private function line(array $overrides = []): array
    {
        return [
            'type' => 'retake',
            'year_level' => 2,
            'semesters' => [1],
            'subject' => 'Principles of Marketing',
            'with_batch_id' => Batch::where('code', 'B24')->value('id'),
            ...$overrides,
        ];
    }

    public function test_staff_without_permission_is_forbidden(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $student = $this->student();

        $this->actingAs($staff)->getJson('/api/retakes')->assertForbidden();
        $this->actingAs($staff)->postJson("/api/students/{$student->id}/retakes", $this->line())->assertForbidden();
        $this->actingAs($staff)->getJson('/api/student-problems')->assertForbidden();
        $this->actingAs($staff)->postJson("/api/students/{$student->id}/problems", ['note' => 'x'])->assertForbidden();
        $this->actingAs($staff)->getJson('/api/student-picker?search=Sok')->assertForbidden();
    }

    public function test_both_semesters_create_one_line_each_and_list_counts_them(): void
    {
        $student = $this->student();

        $this->actingAs($this->admin)
            ->postJson("/api/students/{$student->id}/retakes", $this->line(['semesters' => [2, 1], 'subject' => '  Principles   of Marketing ']))
            ->assertCreated()
            ->assertJsonCount(2, 'data')
            ->assertJsonPath('data.0.semester', 1)
            ->assertJsonPath('data.1.semester', 2)
            ->assertJsonPath('data.0.subject', 'Principles of Marketing')
            ->assertJsonPath('data.0.with_batch', 'B24');

        $this->actingAs($this->admin)
            ->postJson("/api/students/{$student->id}/retakes", $this->line(['type' => 'add', 'year_level' => 3, 'subject' => 'English']))
            ->assertCreated();

        $this->actingAs($this->admin)->getJson('/api/retakes')
            ->assertOk()
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.student_code', '0022909')
            ->assertJsonPath('data.0.retake_count', 2)
            ->assertJsonPath('data.0.add_count', 1);

        $this->actingAs($this->admin)->getJson('/api/retakes?type=add&year_level=2')->assertJsonCount(0, 'data');
        $this->actingAs($this->admin)->getJson("/api/students/{$student->id}/retakes")->assertJsonCount(3, 'data');

        // Not part of the official semester status lines.
        $this->assertSame(0, $student->termRecords()->count());
    }

    public function test_same_subject_twice_in_the_same_semester_is_rejected_whatever_the_case(): void
    {
        $student = $this->student();
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line())->assertCreated();

        $this->actingAs($this->admin)
            ->postJson("/api/students/{$student->id}/retakes", $this->line(['semesters' => [1, 2], 'subject' => 'principles of marketing']))
            ->assertUnprocessable()
            ->assertJsonValidationErrors('subject');
        // Nothing saved for semester 2 either: the whole request is refused.
        $this->assertSame(1, $student->retakes()->count());

        // Same subject as "Add Subject", or in another semester, is a different line.
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['type' => 'add']))->assertCreated();
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['semesters' => [2]]))->assertCreated();
    }

    public function test_update_checks_duplicates_but_not_against_itself(): void
    {
        $student = $this->student();
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['semesters' => [1, 2]]));
        [$first, $second] = $student->retakes()->orderBy('semester')->get();

        $payload = ['type' => 'retake', 'year_level' => 2, 'subject' => 'Principles of Marketing', 'note' => 'Moved'];
        $this->actingAs($this->admin)->putJson("/api/students/{$student->id}/retakes/{$first->id}", $payload + ['semester' => 1])
            ->assertOk()->assertJsonPath('data.note', 'Moved');
        $this->actingAs($this->admin)->putJson("/api/students/{$student->id}/retakes/{$first->id}", $payload + ['semester' => 2])
            ->assertUnprocessable();

        $this->actingAs($this->admin)->deleteJson("/api/students/{$student->id}/retakes/{$second->id}")->assertOk();
        $this->assertSame(1, $student->retakes()->count());
    }

    public function test_invalid_lines_are_rejected(): void
    {
        $student = $this->student();

        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['year_level' => 6]))
            ->assertJsonValidationErrors('year_level');
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['type' => 'other']))
            ->assertJsonValidationErrors('type');
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['subject' => '']))
            ->assertJsonValidationErrors('subject');
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['semesters' => [3]]))
            ->assertJsonValidationErrors('semesters.0');
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['semesters' => [1, 1]]))
            ->assertJsonValidationErrors('semesters.0');
    }

    public function test_a_line_of_another_student_cannot_be_changed_through_this_student(): void
    {
        $student = $this->student();
        $other = $this->student('0022910');
        $this->actingAs($this->admin)->postJson("/api/students/{$other->id}/retakes", $this->line());
        $line = $other->retakes()->first();

        $this->actingAs($this->admin)->deleteJson("/api/students/{$student->id}/retakes/{$line->id}")->assertNotFound();
    }

    public function test_campus_limited_user_cannot_see_or_change_students_of_another_campus(): void
    {
        $mine = $this->student('0022909', $this->campusA);
        $theirs = $this->student('0022910', $this->campusB);
        $this->actingAs($this->admin)->postJson("/api/students/{$mine->id}/retakes", $this->line());
        $this->actingAs($this->admin)->postJson("/api/students/{$theirs->id}/retakes", $this->line());
        $this->actingAs($this->admin)->postJson("/api/students/{$theirs->id}/problems", ['note' => 'Other campus']);

        $limited = User::factory()->create(['is_active' => true]);
        $limited->roles()->sync($this->admin->roles->pluck('id'));
        $limited->campuses()->sync([$this->campusA->id]);

        $this->actingAs($limited)->getJson('/api/retakes')->assertJsonCount(1, 'data')->assertJsonPath('data.0.student_code', '0022909');
        $this->actingAs($limited)->getJson('/api/student-picker?search=00229')->assertJsonCount(1, 'data');
        $this->actingAs($limited)->getJson('/api/student-problems')->assertJsonCount(0, 'data');
        $this->actingAs($limited)->postJson("/api/students/{$theirs->id}/retakes", $this->line(['semesters' => [2]]))->assertNotFound();
        $this->actingAs($limited)->postJson("/api/students/{$theirs->id}/problems", ['note' => 'x'])->assertNotFound();
    }

    public function test_subject_suggestions_merge_exam_subjects_and_typed_subjects(): void
    {
        ExamSubject::create(['code' => 'ACC1', 'name_en' => 'Accounting I']);
        $student = $this->student();
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['subject' => 'accounting i']));
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/retakes", $this->line(['subject' => 'Business Law']));

        $this->actingAs($this->admin)->getJson('/api/retakes/subjects')
            ->assertOk()
            ->assertExactJson(['data' => ['Accounting I', 'Business Law']]);
    }

    public function test_problem_can_be_added_solved_and_reopened(): void
    {
        $student = $this->student();

        $id = $this->actingAs($this->admin)
            ->postJson("/api/students/{$student->id}/problems", ['note' => ' Paid twice, waiting refund. '])
            ->assertCreated()
            ->assertJsonPath('data.note', 'Paid twice, waiting refund.')
            ->assertJsonPath('data.solved', false)
            ->json('data.id');

        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/problems", ['note' => ''])
            ->assertJsonValidationErrors('note');

        $this->actingAs($this->admin)->getJson('/api/student-problems')
            ->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.student.student_code', '0022909');

        $this->actingAs($this->admin)->putJson("/api/students/{$student->id}/problems/{$id}", ['solved' => true])
            ->assertOk()
            ->assertJsonPath('data.solved', true)
            ->assertJsonPath('data.solved_by', $this->admin->name)
            ->assertJsonPath('data.note', 'Paid twice, waiting refund.');

        // Open list (default) no longer shows it; "solved" and "all" do.
        $this->actingAs($this->admin)->getJson('/api/student-problems')->assertJsonCount(0, 'data');
        $this->actingAs($this->admin)->getJson('/api/student-problems?state=solved')->assertJsonCount(1, 'data');
        $this->actingAs($this->admin)->getJson('/api/student-problems?state=all')->assertJsonCount(1, 'data');

        $this->actingAs($this->admin)->putJson("/api/students/{$student->id}/problems/{$id}", ['solved' => false])
            ->assertJsonPath('data.solved', false)
            ->assertJsonPath('data.solved_at', null);

        $this->actingAs($this->admin)->deleteJson("/api/students/{$student->id}/problems/{$id}")->assertOk();
        $this->assertSame(0, $student->problems()->count());
    }

    /** A workbook like the registrar's: Students first, then the two extra sheets (header row + rows). */
    private function workbook(array $retakeRows, array $problemRows): UploadedFile
    {
        $header = ['N.O', 'Batch', 'Khmer Name', 'English Name', 'ID', 'Majors / Skills', 'Y1S1', 'Y1S2', 'Y2S1', 'Y2S2', 'All infor. of st. take note in this column.'];
        $path = tempnam(sys_get_temp_dir(), 'cases').'.xlsx';
        $writer = new XlsxWriter;
        $writer->openToFile($path);
        $writer->getCurrentSheet()->setName('Students');
        $writer->addRow(Row::fromValues($header));
        foreach (['Retake & Add Subject' => $retakeRows, "Student's Problem" => $problemRows] as $name => $rows) {
            $writer->addNewSheetAndMakeItCurrent()->setName($name);
            $writer->addRow(Row::fromValues($header));
            foreach ($rows as $row) {
                $writer->addRow(Row::fromValues($row));
            }
        }
        $writer->close();

        return new UploadedFile($path, 'TK_B23.xlsx', null, null, true);
    }

    public function test_retake_sheet_import_previews_then_saves_one_line_per_marked_semester(): void
    {
        $student = $this->student('0022909');
        $this->student('0022910', $this->campusB);
        $b23 = Batch::where('code', 'B23')->value('id');
        $file = fn () => $this->workbook([
            [1, 'B22', 'សុខ', 'Sok Dara', '0022909', 'Computer Science', 'Retake Subject', null, 'Add Subject', 'Active', "Retake Principle Management\nwith B23"],
            [2, 'B20', 'ចាន់', 'Chan Thy', '0099999', 'Computer Science', 'Retake Subject', null, null, null, null],
            [3, 'B22', 'សុខ', 'Other Campus', '0022910', 'Computer Science', 'Active', null, null, null, null],
        ], []);

        $preview = $this->actingAs($this->admin)
            ->post('/api/retakes/import', ['file' => $file(), 'dry_run' => 1, 'with_batch_id' => $b23], ['Accept' => 'application/json'])
            ->assertOk()
            ->assertJsonPath('total_rows', 3)
            ->assertJsonPath('created', 2)
            ->assertJsonPath('failed', 2);
        $this->assertStringContainsString('not registered', $preview->json('errors.0.messages.0'));
        $this->assertSame(0, $student->retakes()->count());

        $this->actingAs($this->admin)
            ->post('/api/retakes/import', ['file' => $file(), 'dry_run' => 0, 'with_batch_id' => $b23], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('created', 2);

        $lines = $student->retakes()->orderBy('year_level')->get();
        $this->assertSame([['retake', 1, 1], ['add', 2, 1]], $lines->map(fn ($l) => [$l->type, $l->year_level, $l->semester])->all());
        $this->assertNull($lines[0]->subject);
        $this->assertSame($b23, $lines[0]->with_batch_id);
        $this->assertSame("Retake Principle Management\nwith B23", $lines[0]->note);
        // Nothing official changed.
        $this->assertSame(0, $student->termRecords()->count());

        // Importing the same file again adds nothing.
        $this->actingAs($this->admin)
            ->post('/api/retakes/import', ['file' => $file(), 'dry_run' => 0, 'with_batch_id' => $b23], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('created', 0)->assertJsonPath('warning_rows', 1);
        $this->assertSame(2, $student->retakes()->count());
    }

    public function test_problem_sheet_import_records_other_semesters_and_note(): void
    {
        $student = $this->student('0022909');
        $file = fn () => $this->workbook([], [
            [1, 'B20', 'សុខ', 'Sok Dara', '22909', 'Computer Science', 'Other', null, 'Other', null, 'Waiting for ministry list'],
        ]);

        $this->actingAs($this->admin)
            ->post('/api/student-problems/import', ['file' => $file(), 'dry_run' => 0], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('created', 1)->assertJsonPath('failed', 0);

        $problem = $student->problems()->firstOrFail();
        $this->assertSame("Status \"Other\" in Y1S1, Y2S1.\nWaiting for ministry list", $problem->note);
        $this->assertNull($problem->solved_at);

        $this->actingAs($this->admin)
            ->post('/api/student-problems/import', ['file' => $file(), 'dry_run' => 0], ['Accept' => 'application/json'])
            ->assertOk()->assertJsonPath('created', 0);
        $this->assertSame(1, $student->problems()->count());
    }

    public function test_import_without_the_sheet_or_permission_is_refused(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'cases').'.xlsx';
        $writer = new XlsxWriter;
        $writer->openToFile($path);
        $writer->getCurrentSheet()->setName('Students');
        $writer->addRow(Row::fromValues(['ID']));
        $writer->addNewSheetAndMakeItCurrent()->setName('Needs fixing');
        $writer->addRow(Row::fromValues(['ID']));
        $writer->close();

        $this->actingAs($this->admin)
            ->post('/api/retakes/import', ['file' => new UploadedFile($path, 'x.xlsx', null, null, true), 'dry_run' => 1], ['Accept' => 'application/json'])
            ->assertUnprocessable()
            ->assertJsonPath('fatal', 'This file has no "Retake & Add Subject" sheet (it has: Students, Needs fixing).');

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)
            ->post('/api/student-problems/import', ['file' => $this->workbook([], []), 'dry_run' => 1], ['Accept' => 'application/json'])
            ->assertForbidden();
    }

    public function test_problems_of_deleted_students_are_left_out_of_the_list(): void
    {
        $student = $this->student();
        $this->actingAs($this->admin)->postJson("/api/students/{$student->id}/problems", ['note' => 'Case']);
        $student->delete();

        $this->actingAs($this->admin)->getJson('/api/student-problems?state=all')->assertJsonCount(0, 'data');
    }
}
