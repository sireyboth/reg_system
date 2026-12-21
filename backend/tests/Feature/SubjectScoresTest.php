<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Batch;
use App\Models\CurriculumSubject;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Student;
use App\Models\StudentSubjectResult;
use App\Models\StudentTermRecord;
use App\Models\User;
use App\Services\Grading\GradingService;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

class SubjectScoresTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Major $major;

    private DegreeType $bachelor;

    private Student $student;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $this->major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $this->bachelor = DegreeType::where('code', 'BACH')->firstOrFail();
        $batch = Batch::create(['code' => 'B20', 'name_en' => 'Batch 20', 'start_year' => 2020]);
        $this->student = Student::factory()->create([
            'major_id' => $this->major->id, 'degree_type_id' => $this->bachelor->id, 'batch_id' => $batch->id,
            'student_code' => '0022909', // padded ID: scores must not depend on how the ID is written
        ]);
    }

    private function subject(string $code, int $semesterNo, array $extra = []): CurriculumSubject
    {
        return CurriculumSubject::create([
            'code' => $code, 'name_en' => "Subject {$code}", 'major_id' => $this->major->id, 'degree_type_id' => $this->bachelor->id,
            'semester' => CurriculumSubject::semesterLabel($semesterNo), 'semester_no' => $semesterNo,
            'display_order' => $extra['display_order'] ?? 1, 'credits' => 3, ...$extra,
        ]);
    }

    private function enter(CurriculumSubject $subject, float|int|null $score, ?string $code = null, int $attempt = 1): StudentSubjectResult
    {
        return StudentSubjectResult::create([
            'student_id' => $this->student->id, 'subject_id' => $subject->id, 'attempt_no' => $attempt,
            ...app(GradingService::class)->result($score, $code),
        ]);
    }

    private function summary(): array
    {
        return app(GradingService::class)->summary($this->student->fresh());
    }

    private function scores(array $rows, int $semester = 1): array
    {
        return ['semester' => $semester, 'rows' => $rows];
    }

    // ---- Grade scale ------------------------------------------------------------------------------

    #[DataProvider('edges')]
    public function test_grade_edges(float $score, string $letter, float $points): void
    {
        $grade = app(GradingService::class)->gradeFor($score);

        $this->assertSame($letter, $grade->letter);
        $this->assertSame($points, $grade->grade_point);
    }

    public static function edges(): array
    {
        return [
            '49.99' => [49.99, 'F', 0.0], '50' => [50, 'D', 1.75], '54.5' => [54.5, 'D', 1.75], '55' => [55, 'C-', 2.0],
            '95.5' => [95.5, 'A', 3.75], '96' => [96, 'A+', 4.0], '100' => [100, 'A+', 4.0], '0' => [0, 'F', 0.0],
        ];
    }

    public function test_pass_mark_is_50(): void
    {
        $grading = app(GradingService::class);

        $this->assertFalse($grading->isPassingScore(49.99));
        $this->assertTrue($grading->isPassingScore(50));
    }

    public function test_score_and_special_code_are_exclusive_and_validated(): void
    {
        $grading = app(GradingService::class);

        $this->assertSame('IP', $grading->result(null, 'ip')['special_code']);
        $this->expectException(\InvalidArgumentException::class);
        $grading->result(80, 'IP');
    }

    // ---- Totals ------------------------------------------------------------------------------------

    public function test_gpa_and_credits_completed_with_an_in_progress_subject(): void
    {
        // 30 subjects at B (3.00) + 9 at C+ (2.50) = 112.5 grade points over 39 three-credit subjects.
        foreach (range(1, 39) as $i) {
            $this->enter($this->subject("S{$i}", ($i - 1) % 8 + 1), $i <= 30 ? 78 : 66);
        }
        $this->enter($this->subject('IP1', 8), null, 'IP');

        $cumulative = $this->summary()['cumulative'];

        $this->assertEquals(117.00, $cumulative['credits_completed']);
        $this->assertEquals(2.88, $cumulative['gpa']);
    }

    public function test_f_counts_as_zero_in_gpa_and_special_codes_are_left_out(): void
    {
        $this->enter($this->subject('A1', 1), 90);   // 3.75
        $this->enter($this->subject('A2', 1), 30);   // F, 0.00
        $this->enter($this->subject('A3', 1), null, 'W');

        $semester = $this->summary()['semesters'][0];

        $this->assertEquals(1.88, $semester['gpa']); // (3.75*3 + 0*3) / 6
        $this->assertEquals(3.0, $semester['credits_completed']);
    }

    // ---- scored_through ----------------------------------------------------------------------------

    public function test_in_progress_subject_does_not_stop_scored_through(): void
    {
        $this->enter($this->subject('A1', 1), 80);
        $this->enter($this->subject('A2', 1), null, 'IP');
        $this->enter($this->subject('B1', 2), null, 'W');
        $this->enter($this->subject('B2', 2), null, 'WP');
        $this->enter($this->subject('B3', 2), null, 'I');
        $this->subject('C1', 3); // no result yet

        $this->assertSame(2, $this->summary()['scored_through']);
    }

    public function test_failed_or_missing_subject_stops_scored_through(): void
    {
        $this->enter($this->subject('A1', 1), 80);
        $this->enter($this->subject('B1', 2), 40);   // F
        $this->enter($this->subject('C1', 3), 90);   // a gap before it: does not count

        $this->assertSame(1, $this->summary()['scored_through']);
    }

    public function test_retake_replaces_the_failed_attempt(): void
    {
        $a1 = $this->subject('A1', 1);
        $this->enter($this->subject('A2', 1), 75);
        $this->enter($this->subject('A3', 1), 70);

        $this->enter($a1, 40); // F
        $this->assertSame(0, $this->summary()['scored_through']);

        $this->enter($a1, 82, null, 2); // retake: B+
        $summary = $this->summary();

        $this->assertSame(1, $summary['scored_through']);
        $this->assertEquals(9.0, $summary['semesters'][0]['credits_completed']);
        // Only the B+ counts: (3.25 + 3.00 + 2.75) / 3 = 3.00
        $this->assertEquals(3.0, $summary['cumulative']['gpa']);
    }

    // ---- paid_through ------------------------------------------------------------------------------

    public function test_paid_through_stops_at_the_first_unpaid_semester(): void
    {
        foreach ([[1, 1, true], [1, 2, false], [2, 1, true]] as [$year, $sem, $paid]) {
            $this->student->termRecords()->create(['year_level' => $year, 'semester' => $sem, 'status' => 'active', 'is_paid' => $paid]);
        }
        $this->assertSame(1, $this->summary()['paid_through']);

        StudentTermRecord::where('year_level', 1)->where('semester', 2)->update(['is_paid' => true]);
        $this->assertSame(3, $this->summary()['paid_through']);
    }

    // ---- API ---------------------------------------------------------------------------------------

    public function test_enter_scores_retake_and_log_through_the_api(): void
    {
        $a1 = $this->subject('A1', 1, ['display_order' => 2]);
        $a2 = $this->subject('A2', 1, ['display_order' => 1]);
        $url = "/api/students/{$this->student->id}/scores";

        // Preview does not save.
        $rows = [['subject_id' => $a1->id, 'score' => 45], ['subject_id' => $a2->id, 'score' => 85]];
        $this->actingAs($this->admin)->postJson("{$url}/preview", $this->scores($rows))
            ->assertOk()->assertJsonPath('data.semester.total_score', 130)->assertJsonPath('data.semester.average_score', 65);
        $this->assertSame(0, StudentSubjectResult::count());

        $response = $this->actingAs($this->admin)->putJson($url, $this->scores($rows))->assertOk();
        $this->assertSame(['A2', 'A1'], collect($response->json('data.subjects'))->pluck('code')->all()); // display_order, not code
        $response->assertJsonPath('data.subjects.1.can_retake', true)->assertJsonPath('data.subjects.0.can_retake', false);

        // A passed subject cannot be retaken; the failed one can.
        $this->actingAs($this->admin)->postJson("{$url}/retake", ['subject_id' => $a2->id, 'score' => 90])->assertUnprocessable();
        $retake = $this->actingAs($this->admin)->postJson("{$url}/retake", ['subject_id' => $a1->id, 'score' => 77])->assertOk();

        $retake->assertJsonPath('data.subjects.1.result.attempt_no', 2)
            ->assertJsonPath('data.subjects.1.result.letter', 'B')
            ->assertJsonCount(2, 'data.subjects.1.attempts')
            ->assertJsonPath('data.summary.scored_through', 1);

        $this->assertSame(3, ActivityLog::where('subject_type', $this->student->getMorphClass())
            ->where('subject_id', $this->student->id)->where('record_type', 'StudentSubjectResult')->where('event', 'created')->count());
    }

    public function test_changing_a_score_recalculates_the_letter_and_logs_it(): void
    {
        $a1 = $this->subject('A1', 1);
        $url = "/api/students/{$this->student->id}/scores";

        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $a1->id, 'score' => 54.5]]))->assertOk();
        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $a1->id, 'score' => 55]]))
            ->assertJsonPath('data.subjects.0.result.letter', 'C-');
        // Sending the same value again writes nothing.
        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $a1->id, 'score' => 55]]))->assertOk();

        $this->assertSame(1, ActivityLog::where('record_type', 'StudentSubjectResult')->where('event', 'updated')->count());
    }

    public function test_invalid_scores_are_rejected(): void
    {
        $a1 = $this->subject('A1', 1);
        $other = $this->subject('B1', 2);
        $url = "/api/students/{$this->student->id}/scores";

        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $a1->id, 'score' => 101]]))->assertUnprocessable();
        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $a1->id, 'score' => 50, 'special_code' => 'IP']]))->assertUnprocessable();
        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $a1->id, 'special_code' => 'XX']]))->assertUnprocessable();
        // A subject of another semester cannot be scored in this grid.
        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $other->id, 'score' => 60]]))->assertUnprocessable();
    }

    public function test_special_subject_needs_typed_credits(): void
    {
        $thesis = $this->subject('THS', 8, ['is_special' => true]);
        $url = "/api/students/{$this->student->id}/scores";

        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $thesis->id, 'score' => 88]], 8))->assertUnprocessable();
        $this->actingAs($this->admin)->putJson($url, $this->scores([['subject_id' => $thesis->id, 'score' => 88, 'credits' => 6]], 8))->assertOk();

        $this->assertEquals(6.0, $this->summary()['cumulative']['credits_completed']);
    }

    public function test_staff_without_permission_cannot_read_or_write_scores(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $url = "/api/students/{$this->student->id}/scores";

        $this->actingAs($staff)->getJson($url)->assertForbidden();
        $this->actingAs($staff)->putJson($url, $this->scores([]))->assertForbidden();
        $this->actingAs($staff)->getJson('/api/curriculum-subjects')->assertForbidden();
    }

    // ---- Subjects (Academic Setup) -----------------------------------------------------------------

    private function subjectPayload(array $overrides = []): array
    {
        return [
            'code' => 'CS101', 'name_en' => 'Programming I', 'major_id' => $this->major->id, 'degree_type_id' => $this->bachelor->id,
            'semester' => 'Y1S1', ...$overrides,
        ];
    }

    public function test_subject_crud_defaults_and_ordering(): void
    {
        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects', $this->subjectPayload(['code' => 'ZZZ']))
            ->assertCreated()->assertJsonPath('data.semester_no', 1)->assertJsonPath('data.credits', 3)->assertJsonPath('data.display_order', 1);
        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects', $this->subjectPayload(['code' => 'AAA']))
            ->assertCreated()->assertJsonPath('data.display_order', 2);

        $codes = $this->actingAs($this->admin)->getJson('/api/curriculum-subjects?search=')->json('data.*.code');
        $this->assertSame(['ZZZ', 'AAA'], $codes);

        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects', $this->subjectPayload(['code' => 'ZZZ']))
            ->assertUnprocessable()->assertJsonValidationErrors('code');
    }

    public function test_special_subjects_are_only_allowed_in_year_4_and_associate_stops_at_y2s2(): void
    {
        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects', $this->subjectPayload(['is_special' => true, 'semester' => 'Y3S2']))
            ->assertUnprocessable()->assertJsonValidationErrors('is_special');
        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects', $this->subjectPayload(['is_special' => true, 'semester' => 'Y4S1', 'code' => 'INT']))->assertCreated();

        $associate = DegreeType::where('code', 'ASSOC')->firstOrFail();
        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects', $this->subjectPayload(['degree_type_id' => $associate->id, 'semester' => 'Y3S1']))
            ->assertUnprocessable()->assertJsonValidationErrors('semester');
    }

    public function test_subjects_follow_the_students_batch(): void
    {
        $old = Batch::create(['code' => 'B15', 'name_en' => 'Batch 15', 'start_year' => 2015]);
        $new = Batch::create(['code' => 'B22', 'name_en' => 'Batch 22', 'start_year' => 2022]);
        $this->subject('OLD', 1, ['to_batch_id' => $old->id]);        // up to batch 15
        $this->subject('NEW', 1, ['from_batch_id' => $new->id]);      // from batch 22
        $this->subject('ALL', 1);

        $codes = app(GradingService::class)->subjectsFor($this->student->load('batch'), 1)->pluck('code')->all();

        $this->assertSame(['ALL'], $codes); // student is batch 20 (2020)
    }

    public function test_subject_excel_import_dry_run_and_update(): void
    {
        $csv = "Code,English name,Khmer name,Major,Degree,Semester,Order,Credits,Special,From batch,To batch,Active\n"
            ."CS101,Programming I,,CS,Bachelor,Y1S1,2,3,,,,\n"
            ."CS102,Programming II,,Computer Science,Bachelor,Y1S2,1,4,,,,Yes\n"
            ."BAD1,Unknown major,,Nope,Bachelor,Y1S1,1,3,,,,\n"
            ."THS,Thesis,,CS,Bachelor,Y1S1,1,6,Yes,,,\n";
        $file = fn () => UploadedFile::fake()->createWithContent('subjects.csv', $csv);

        $dry = $this->actingAs($this->admin)->postJson('/api/curriculum-subjects/import', ['file' => $file(), 'dry_run' => true])->assertOk();
        $dry->assertJsonPath('created', 2)->assertJsonPath('skipped', 2);
        $this->assertSame(0, CurriculumSubject::count());

        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects/import', ['file' => $file()])->assertOk();
        $this->assertSame(2, CurriculumSubject::count());
        $this->assertEquals(4.0, CurriculumSubject::where('code', 'CS102')->value('credits'));

        // Importing again updates instead of duplicating.
        $this->actingAs($this->admin)->postJson('/api/curriculum-subjects/import', ['file' => $file()])->assertOk()->assertJsonPath('updated', 2);
        $this->assertSame(2, CurriculumSubject::count());
    }

    // ---- Student fields ----------------------------------------------------------------------------

    public function test_student_surname_given_name_and_birth_details_can_be_edited(): void
    {
        $payload = [
            'student_code' => $this->student->student_code, 'batch_id' => $this->student->batch_id, 'name_kh' => $this->student->name_kh,
            'name_en' => 'Sok Dara', 'surname' => 'Sok', 'given_name' => 'Dara', 'gender' => 'M', 'date_of_birth' => '2000-01-02',
            'degree_type_id' => $this->bachelor->id, 'shift_id' => $this->student->shift_id, 'major_id' => $this->major->id,
            'campus_id' => $this->student->campus_id, 'intake_id' => $this->student->intake_id, 'status' => 'new',
            'registered_at' => '2020-10-01', 'place_of_birth' => 'Phnom Penh', 'address' => 'Street 1', 'nationality' => 'Khmer',
        ];

        $this->actingAs($this->admin)->putJson("/api/students/{$this->student->id}", $payload)->assertOk()
            ->assertJsonPath('data.surname', 'Sok')->assertJsonPath('data.given_name', 'Dara')
            ->assertJsonPath('data.place_of_birth', 'Phnom Penh')->assertJsonPath('data.address', 'Street 1')->assertJsonPath('data.nationality', 'Khmer');
    }
}
