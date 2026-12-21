<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\CertificateSubjectResult;
use App\Models\Letter;
use App\Models\Province;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/** Official Transcript print: rows up to the transcript limit, latest attempts only, frozen on first print. */
class LetterTranscriptTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $tk;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->tk = Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork']);
    }

    private function row(string $title, float|int $score): array
    {
        return ['code' => strtoupper(substr($title, 0, 3)), 'title' => $title, 'credits' => 3, 'score' => $score, 'special_code' => null];
    }

    private function details(): array
    {
        $province = Province::where('code', 'PHNOM_PENH')->value('id');

        return [
            'student_code' => '0001234', 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា',
            'gender' => 'M', 'date_of_birth' => '2000-01-02', 'nationality' => 'Khmer', 'place_of_birth_province_id' => $province,
            'current_address_province_id' => $province, 'batch' => 'B20', 'major' => 'Computer Science', 'degree' => 'Bachelor',
            'academic_year' => '2020-2024',
        ];
    }

    /** Saves a record through the API and returns its id. */
    private function record(array $semesters, array $paid): int
    {
        return $this->actingAs($this->admin)->postJson('/api/certificate-records', [...$this->details(), 'paid_semesters' => $paid, 'in_register_in' => true, 'semesters' => $semesters])
            ->assertCreated()->json('data.id');
    }

    private function letter(int $recordId, array $over = []): Letter
    {
        $id = $this->actingAs($this->admin)->postJson('/api/letters', [
            'letter_type' => 'transcript', 'certificate_record_id' => $recordId, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Kieng Rotana, Ph.D.', 'issue_date' => '2026-06-15', ...$over,
        ])->assertCreated()->json('data.id');

        return Letter::findOrFail($id);
    }

    private function page(Letter $letter): TestResponse
    {
        return $this->actingAs($this->admin)->getJson("/api/letters/{$letter->id}/transcript");
    }

    public function test_a_retake_prints_only_the_new_grade_and_rows_stop_at_the_transcript_limit(): void
    {
        // Semesters 1-3 are scored and paid, semester 2 has a retake, semester 4 is paid but has no scores yet.
        $id = $this->record([1 => [$this->row('Math', 80)], 2 => [$this->row('Physics', 40)], 3 => [$this->row('Chem', 90)]], [1, 2, 3, 4]);
        $failed = CertificateSubjectResult::where('semester_no', 2)->firstOrFail();
        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", [...$this->details(), 'semesters' => [2 => [['retake_of_id' => $failed->id, 'title' => 'Physics', 'credits' => 3, 'score' => 70]]],
        ])->assertOk();

        $r = $this->page($this->letter($id))->assertOk();

        $r->assertJsonCount(3, 'data.semesters')->assertJsonCount(1, 'data.semesters.2');
        $r->assertJsonPath('data.semesters.2.0.grade', 'B-')->assertJsonMissingPath('data.semesters.4');
    }

    public function test_totals_of_the_38_subject_sample_are_114_credits_and_gpa_2_80(): void
    {
        // 23 x B (3.00) + 15 x C+ (2.50) = 106.5 grade points over 38 three-credit subjects: 5 a semester for Y1-Y3, 4 for Y4.
        $scores = [...array_fill(0, 23, 75), ...array_fill(0, 15, 65)];
        $semesters = [];
        $n = 0;
        foreach (range(1, 8) as $no) {
            foreach (range(1, $no <= 6 ? 5 : 4) as $_) {
                $semesters[$no][] = $this->row('Subject '.(++$n), $scores[$n - 1]);
            }
        }

        $r = $this->page($this->letter($this->record($semesters, range(1, 8))))->assertOk();

        $this->assertSame(38, collect($r->json('data.semesters'))->flatten(1)->count());
        $this->assertEquals(114.0, $r->json('data.total_credits'));
        $this->assertEquals(2.8, $r->json('data.gpa'));
    }

    public function test_after_the_first_print_a_score_edit_does_not_change_the_rows_and_refresh_works_until_done(): void
    {
        $id = $this->record([1 => [$this->row('Math', 80)]], [1]);
        $letter = $this->letter($id);
        $this->assertNull($letter->printed_at);

        $this->actingAs($this->admin)->postJson("/api/letters/{$letter->id}/transcript/print")->assertOk()->assertJsonPath('data.semesters.1.0.grade', 'B+');
        $letter->refresh();
        $this->assertNotNull($letter->printed_at);
        $this->assertNotNull($letter->snap_transcript);

        // The score is edited after the transcript was printed: the page still shows what was issued.
        $slot = CertificateSubjectResult::where('semester_no', 1)->firstOrFail();
        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", [...$this->details(), 'semesters' => [1 => [['id' => $slot->id, 'title' => 'Math', 'credits' => 3, 'score' => 95]]]])->assertOk();
        $this->page($letter)->assertJsonPath('data.frozen', true)->assertJsonPath('data.semesters.1.0.grade', 'B+');

        // Refresh rebuilds it while the letter is not Done...
        $this->actingAs($this->admin)->postJson("/api/letters/{$letter->id}/transcript/refresh")->assertOk()->assertJsonPath('data.semesters.1.0.grade', 'A');
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'Letter', 'record_id' => $letter->id, 'event' => 'updated']);

        // ...but not once it is Done.
        $this->actingAs($this->admin)->putJson("/api/letters/{$letter->id}/status", ['status' => 'done'])->assertOk();
        $this->actingAs($this->admin)->postJson("/api/letters/{$letter->id}/transcript/refresh")->assertStatus(422);
    }

    public function test_rows_carry_percent_and_grade_point_but_a_special_code_carries_neither(): void
    {
        $id = $this->record([1 => [$this->row('Math', 90), ['code' => 'TRA', 'title' => 'Transfer credit', 'credits' => 3, 'score' => null, 'special_code' => 'TR']]], [1]);

        $r = $this->page($this->letter($id))->assertOk();

        $r->assertJsonPath('data.semesters.1.0.grade', 'A')->assertJsonPath('data.semesters.1.0.grade_point', 3.75);
        $this->assertEquals(90, $r->json('data.semesters.1.0.score'));
        $r->assertJsonPath('data.semesters.1.1.score', null)->assertJsonPath('data.semesters.1.1.grade_point', null);
    }

    public function test_transferred_years_print_as_one_block_and_add_nothing_to_the_totals(): void
    {
        // Years 1 and 2 were done elsewhere (nothing paid or scored here); years 3 and 4 are scored and paid.
        $id = $this->record([5 => [$this->row('Chem', 90)], 6 => [$this->row('Bio', 90)]], [5, 6]);
        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", [
            ...$this->details(), 'transferred_from' => [1 => 'Asia HRDI', 2 => 'Asia HRDI'],
            // Rows typed for a transferred year are ignored, never saved.
            'semesters' => [1 => [$this->row('Ignored', 10)]],
        ])->assertOk()->assertJsonPath('data.transferred_from.1', 'Asia HRDI');
        $this->assertDatabaseMissing('certificate_subject_results', ['title' => 'Ignored']);

        $r = $this->page($this->letter($id))->assertOk();

        $r->assertJsonPath('data.through', 6)->assertJsonPath('data.transfers.1', 'Asia HRDI')->assertJsonPath('data.transfers.2', 'Asia HRDI');
        $r->assertJsonMissingPath('data.semesters.1')->assertJsonMissingPath('data.semesters.4');
        $this->assertEquals(6.0, $r->json('data.total_credits'));
        $this->assertEquals(3.75, $r->json('data.gpa'));
    }

    public function test_only_a_transcript_letter_that_is_not_cancelled_can_be_printed(): void
    {
        $id = $this->record([1 => [$this->row('Math', 80)]], [1]);
        $letter = $this->letter($id);
        $this->actingAs($this->admin)->postJson("/api/letters/{$letter->id}/cancel", ['reason' => 'Wrong'])->assertOk();
        $this->page($letter)->assertStatus(422);

        $other = $this->letter($id, ['letter_type' => 'status_certification']);
        $this->page($other)->assertStatus(422);
    }
}
