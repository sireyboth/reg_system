<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\CertificateRecord;
use App\Models\CertificateSubjectResult;
use App\Models\CurriculumSubject;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Province;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Payments, scores, registers and "Can print" of a certificate record. */
class CertificateScoresTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function details(array $over = []): array
    {
        return [
            'student_code' => '0001234', 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា',
            'gender' => 'M', 'date_of_birth' => '2000-01-02', 'nationality' => 'Khmer', 'place_of_birth_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'),
            'current_address_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'), 'batch' => 'B20', 'major' => 'Computer Science', 'degree' => 'Bachelor', 'academic_year' => '2020-2024',
            ...$over,
        ];
    }

    private function row(string $title, float|int|null $score, ?string $code = null, array $over = []): array
    {
        return ['code' => strtoupper(substr($title, 0, 3)), 'title' => $title, 'credits' => 3, 'score' => $score, 'special_code' => $code, ...$over];
    }

    /** One passing 3-credit subject in each listed semester. */
    private function passing(array $semesters): array
    {
        return collect($semesters)->mapWithKeys(fn ($no) => [$no => [$this->row("Subject {$no}", 80)]])->all();
    }

    private function save(array $payload, ?int $id = null): \Illuminate\Testing\TestResponse
    {
        return $id
            ? $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", $payload)
            : $this->actingAs($this->admin)->postJson('/api/certificate-records', $payload);
    }

    private function doc(array $response, string $key): array
    {
        return collect($response['data']['calc']['documents'])->firstWhere('key', $key);
    }

    // ---- paid_through / scored_through / GPA ---------------------------------------------------------

    public function test_paid_through_is_the_highest_semester_with_everything_before_it_ticked(): void
    {
        $r = $this->save([...$this->details(), 'paid_semesters' => [1, 2, 4]])->assertCreated();

        $r->assertJsonPath('data.calc.paid_through', 2)->assertJsonPath('data.paid_semesters', [1, 2, 4]);
    }

    public function test_scored_through_stops_at_a_failed_row_and_moves_on_after_a_passing_retake(): void
    {
        $r = $this->save([...$this->details(), 'semesters' => [1 => [$this->row('Math', 80)], 2 => [$this->row('Physics', 40)], 3 => [$this->row('Chem', 90)]]])->assertCreated();
        $r->assertJsonPath('data.calc.scored_through', 1);

        $failed = $r->json('data.semesters.2.0');
        $id = $r->json('data.id');
        $retake = ['retake_of_id' => $failed['id'], 'title' => 'Physics', 'credits' => 3, 'score' => 70];
        $r = $this->save([...$this->details(), 'semesters' => [2 => [$retake]]], $id)->assertOk();

        $r->assertJsonPath('data.calc.scored_through', 3);
        // Only the latest attempt shows, in the original slot; the failed one stays as history.
        $r->assertJsonPath('data.semesters.2.0.score', 70)->assertJsonCount(1, 'data.semesters.2')->assertJsonPath('data.semesters.2.0.history.0.score', 40);
        $this->assertSame(2, CertificateSubjectResult::where('semester_no', 2)->count());
    }

    public function test_an_in_progress_row_in_the_last_semester_does_not_stop_scored_through(): void
    {
        $semesters = $this->passing([1, 2, 3, 4, 5, 6, 7]);
        $semesters[8] = [$this->row('Thesis', null, 'IP')];

        $this->save([...$this->details(), 'semesters' => $semesters])->assertCreated()->assertJsonPath('data.calc.scored_through', 8);
    }

    public function test_a_semester_without_rows_counts_as_not_complete(): void
    {
        $this->save([...$this->details(), 'semesters' => $this->passing([1, 3])])->assertCreated()->assertJsonPath('data.calc.scored_through', 1);
    }

    public function test_gpa_and_credits_completed(): void
    {
        // 30 rows of B (3.00) + 9 rows of C+ (2.50) = 112.5 grade points over 39 three-credit rows, plus one IP row.
        $rows = array_merge(array_map(fn ($i) => $this->row("B{$i}", 75), range(1, 30)), array_map(fn ($i) => $this->row("C{$i}", 65), range(1, 9)));
        $semesters = [];
        foreach (array_chunk($rows, 5) as $i => $chunk) {
            $semesters[$i + 1] = $chunk;
        }
        $semesters[8][] = $this->row('Thesis', null, 'IP');

        $r = $this->save([...$this->details(), 'semesters' => $semesters])->assertCreated();

        $r->assertJsonPath('data.calc.cumulative.credits_completed', 117)->assertJsonPath('data.calc.cumulative.gpa', 2.88);
        $this->assertEquals(3.0, $r->json('data.calc.semesters.0.gpa')); // semester GPA
    }

    public function test_letter_and_grade_point_are_calculated_never_typed(): void
    {
        $r = $this->save([...$this->details(), 'semesters' => [1 => [$this->row('A', 96.5), $this->row('F', 49.9), $this->row('B', 80)]]])->assertCreated();

        $this->assertSame(['A+', 'F', 'B+'], array_column($r->json('data.semesters.1'), 'letter'));
        $this->assertEquals([4.0, 0.0, 3.25], array_column($r->json('data.semesters.1'), 'grade_point'));
    }

    // ---- Can print --------------------------------------------------------------------------------------

    public function test_can_print_for_a_year_3_student_in_the_register_in(): void
    {
        $r = $this->save([...$this->details(), 'paid_semesters' => [1, 2, 3, 4, 5], 'in_register_in' => true, 'semesters' => $this->passing([1, 2, 3, 4])])->assertCreated()->json();

        $by = fn (string $key) => collect($r['data']['calc']['documents'])->firstWhere('key', $key);
        $transcript = $by('transcript');
        $this->assertTrue($transcript['allowed']);
        $this->assertSame('Transcript up to Y2S2', $transcript['detail']);
        $this->assertTrue($by('foundation')['allowed']);
        $years = collect($by('status_certification')['years']);
        // Paid through Y3S1: a Y3 student in Semester I can get Year 3 (Y3S1); Year 4 is not paid.
        $this->assertSame([true, true, true, false], $years->pluck('allowed')->all());
        $this->assertSame(['Y1S2', 'Y2S2', 'Y3S1', null], $years->pluck('through_label')->all());
        $this->assertSame(['Y3S2 not paid'], $years[3]['reasons']);
        $this->assertFalse($by('pro_certificate_ba')['allowed']);
        $this->assertContains('Tick គល់បញ្ជីចេញ', $by('pro_certificate_ba')['reasons']);
    }

    public function test_status_certification_needs_only_the_current_semester_paid(): void
    {
        // The screenshot case: paid through Y2S1, no scores. Status needs no scores.
        $r = $this->save([...$this->details(), 'paid_semesters' => [1, 2, 3], 'in_register_in' => true])->assertCreated()->json();
        $status = $this->doc($r, 'status_certification');
        $years = collect($status['years']);

        $this->assertTrue($status['allowed']);
        $this->assertSame('Years 1 (Y1S2), 2 (Y2S1)', $status['detail']);
        $this->assertSame([true, true, false, false], $years->pluck('allowed')->all());
        $this->assertSame(['Y2S2 not paid'], $years[2]['reasons']); // the first unpaid semester is named

        // A gap stops it: Y1S1 and Y2S1 ticked but not Y1S2 means paid through Y1S1 only.
        $gap = $this->save([...$this->details(), 'student_code' => 'GAP001', 'paid_semesters' => [1, 3], 'in_register_in' => true])->assertCreated()->json();
        $this->assertSame([true, false, false, false], collect($this->doc($gap, 'status_certification')['years'])->pluck('allowed')->all());
        $this->assertSame(['Y1S2 not paid'], collect($this->doc($gap, 'status_certification')['years'])[1]['reasons']);

        // Nothing paid: every year is no, and the reason is Y1S1.
        $none = $this->save([...$this->details(), 'student_code' => 'NONE01', 'paid_semesters' => [], 'in_register_in' => true])->assertCreated()->json();
        $this->assertFalse($this->doc($none, 'status_certification')['allowed']);
        $this->assertSame(['Y1S1 not paid'], $this->doc($none, 'status_certification')['reasons']);
    }

    public function test_a_transcript_needs_the_in_register_and_a_first_semester_that_is_paid_and_passed(): void
    {
        $r = $this->save([...$this->details(), 'paid_semesters' => [1], 'semesters' => $this->passing([1])])->assertCreated()->json();
        $this->assertFalse($this->doc($r, 'transcript')['allowed']);
        $this->assertContains('Tick គល់បញ្ជីចូល', $this->doc($r, 'transcript')['reasons']);

        $r = $this->save([...$this->details(), 'paid_semesters' => [2], 'in_register_in' => true, 'semesters' => $this->passing([1, 2])], $r['data']['id'])->assertOk()->json();
        $this->assertContains('Y1S1 is not paid', $this->doc($r, 'transcript')['reasons']);
    }

    public function test_an_associate_record_in_the_register_out_gets_pro_aa_without_year_3(): void
    {
        $r = $this->save([...$this->details(['degree' => 'Associate']), 'paid_semesters' => [1, 2, 3, 4], 'in_register_out' => true, 'semesters' => $this->passing([1, 2, 3, 4])])
            ->assertCreated()->json();

        $this->assertTrue($this->doc($r, 'pro_certificate_aa')['allowed']);
        $this->assertFalse($this->doc($r, 'pro_certificate_ba')['allowed']);
        $this->assertContains('Only for Bachelor records', $this->doc($r, 'pro_certificate_ba')['reasons']);
    }

    public function test_pro_ba_needs_all_eight_semesters_paid_and_passed_and_an_in_progress_grade_does_not_count_as_passed(): void
    {
        $semesters = $this->passing([1, 2, 3, 4, 5, 6, 7]) + [8 => [$this->row('Thesis', null, 'IP')]];
        $r = $this->save([...$this->details(), 'paid_semesters' => range(1, 8), 'in_register_out' => true, 'semesters' => $semesters])->assertCreated()->json();
        $this->assertFalse($this->doc($r, 'pro_certificate_ba')['allowed']);

        $semesters[8] = [$this->row('Thesis', 88, null, ['is_special' => true])];
        $r = $this->save([...$this->details(), 'semesters' => $semesters], $r['data']['id'])->assertOk()->json();
        $this->assertTrue($this->doc($r, 'pro_certificate_ba')['allowed']);
    }

    public function test_an_original_certificate_is_bachelor_only_and_needs_the_register_and_every_semester(): void
    {
        $details = [...$this->details(), 'paid_semesters' => range(1, 8), 'semesters' => $this->passing(range(1, 8))];
        $r = $this->save($details)->assertCreated()->json();
        $this->assertContains('Tick គល់បញ្ជីចូល', $this->doc($r, 'original_certificate')['reasons']);
        $this->assertContains('Tick គល់បញ្ជីចេញ', $this->doc($r, 'original_certificate')['reasons']);

        // The out register alone is not enough.
        $r = $this->save([...$details, 'semesters' => [], 'in_register_out' => true], $r['data']['id'])->assertOk()->json();
        $this->assertFalse($this->doc($r, 'original_certificate')['allowed']);
        $details['in_register_in'] = true;

        $r = $this->save([...$details, 'semesters' => [], 'in_register_out' => true, 'paid_semesters' => range(1, 7)], $r['data']['id'])->assertOk()->json();
        $this->assertContains('Y1S1 to Y4S2 must all be paid', $this->doc($r, 'original_certificate')['reasons']);

        $r = $this->save([...$details, 'semesters' => [], 'in_register_out' => true], $r['data']['id'])->assertOk()->json();
        $this->assertTrue($this->doc($r, 'original_certificate')['allowed']);

        $r = $this->save([...$this->details(['student_code' => '2', 'degree' => 'Associate']), 'in_register_out' => true])->assertCreated()->json();
        $this->assertContains('Only for Bachelor records', $this->doc($r, 'original_certificate')['reasons']);
    }

    public function test_an_empty_degree_shows_set_the_degree_on_every_document_and_is_listed_by_the_filter(): void
    {
        $r = $this->save([...$this->details(['degree' => null]), 'in_register_in' => true, 'in_register_out' => true, 'paid_semesters' => range(1, 8), 'semesters' => $this->passing(range(1, 8))])->assertCreated()->json();
        foreach (['transcript', 'foundation', 'pro_certificate_aa', 'pro_certificate_ba', 'original_certificate'] as $key) {
            $this->assertFalse($this->doc($r, $key)['allowed'], $key);
            $this->assertContains('Set the degree', $this->doc($r, $key)['reasons'], $key);
        }

        // A free-text degree that is neither Associate nor Bachelor is "not set" too; "Bachelor of Arts" maps.
        $this->save($this->details(['student_code' => '2', 'degree' => 'Diploma']))->assertCreated();
        $this->save($this->details(['student_code' => '3', 'degree' => 'Bachelor of Arts']))->assertCreated()->assertJsonPath('data.degree_label', 'Bachelor');

        $codes = fn (string $q) => collect($this->actingAs($this->admin)->getJson("/api/certificate-records?{$q}")->assertOk()->json('data'))->pluck('student_code')->sort(SORT_STRING)->values()->all();
        $this->assertSame(['0001234', '2'], $codes('degree=unset'));
        $this->assertSame(['3'], $codes('degree=bachelor'));
    }

    public function test_foundation_is_locked_for_associate_even_when_paid_and_passed(): void
    {
        $r = $this->save([...$this->details(['degree' => 'Associate']), 'in_register_in' => true, 'paid_semesters' => [1, 2], 'semesters' => $this->passing([1, 2])])->assertCreated()->json();

        $this->assertFalse($this->doc($r, 'foundation')['allowed']);
        $this->assertSame(['No Foundation for Associate students (school and Ministry policy)'], $this->doc($r, 'foundation')['reasons']);
    }

    public function test_missing_details_are_the_reason_on_every_document(): void
    {
        $r = $this->save([...$this->details(['nationality' => null]), 'in_register_in' => true, 'paid_semesters' => [1, 2], 'semesters' => $this->passing([1, 2])])->assertCreated()->json();

        $this->assertFalse($this->doc($r, 'foundation')['allowed']);
        $this->assertContains('Missing details: Nationality', $this->doc($r, 'foundation')['reasons']);
    }

    public function test_the_preview_uses_the_same_rules_without_saving_anything(): void
    {
        $payload = [...$this->details(), 'paid_semesters' => [1, 2], 'in_register_in' => true, 'semesters' => [1 => [$this->row('A', 80)], 2 => [$this->row('B', 55)]]];
        $r = $this->actingAs($this->admin)->postJson('/api/certificate-records/preview', $payload)->assertOk();

        $r->assertJsonPath('data.calc.scored_through', 2)->assertJsonPath('data.calc.letters.2.0.letter', 'C-');
        $this->assertTrue($this->doc($r->json(), 'foundation')['allowed']);
        $this->assertSame(0, CertificateRecord::count());
    }

    public function test_the_grade_scale_sent_to_the_form_matches_what_is_stored_at_every_boundary(): void
    {
        $r = $this->actingAs($this->admin)->getJson('/api/certificate-records/grade-scale')->assertOk();
        $scale = $r->json('data.scale');
        $this->assertSame(50, $r->json('data.pass_score'));

        // Each row's min_score, the score just below it, and the extremes: the stored letter must be what the form would show.
        $scores = collect($scale)->flatMap(fn ($s) => [$s['min_score'], $s['min_score'] - 0.01])->push(100)->filter(fn ($s) => $s >= 0)->unique()->values();
        $rows = $scores->map(fn ($s) => $this->row("S{$s}", $s))->all();
        $saved = $this->save([...$this->details(), 'semesters' => [1 => $rows]])->assertCreated()->json('data.semesters.1');

        foreach ($saved as $stored) {
            $expected = collect($scale)->first(fn ($s) => $stored['score'] >= $s['min_score']); // scale is highest first
            $this->assertSame($expected['letter'], $stored['letter'], "score {$stored['score']}");
            $this->assertEquals($expected['grade_point'], $stored['grade_point'], "score {$stored['score']}");
        }
    }

    // ---- Details ------------------------------------------------------------------------------------------

    public function test_a_student_id_can_only_be_on_one_record_and_the_existing_one_is_returned(): void
    {
        $first = $this->save($this->details())->assertCreated()->json('data.id');

        $this->save($this->details(['en_surname' => 'Other']))->assertUnprocessable()
            ->assertJsonPath('code', 'duplicate_student_code')->assertJsonPath('existing.id', $first);
        $this->actingAs($this->admin)->getJson('/api/certificate-records/check-code?student_code=0001234')->assertJsonPath('data.existing.id', $first);
        $this->actingAs($this->admin)->getJson("/api/certificate-records/check-code?student_code=0001234&ignore_id={$first}")->assertJsonPath('data.existing', null);
        // "1234" is a different ID: nothing is zero-padded or trimmed of zeros.
        $this->actingAs($this->admin)->getJson('/api/certificate-records/check-code?student_code=1234')->assertJsonPath('data.existing', null);

        $this->save($this->details(), $first)->assertOk(); // editing itself is fine

        $this->actingAs($this->admin)->deleteJson("/api/certificate-records/{$first}")->assertNoContent();
        $this->save($this->details())->assertCreated(); // a deleted record frees its ID
    }

    public function test_an_incomplete_record_can_be_saved(): void
    {
        $this->save(['student_code' => '77'])->assertCreated()->assertJsonPath('data.calc.documents.0.allowed', false);
    }

    // ---- Scores: validation and retakes -----------------------------------------------------------------------

    public function test_score_rows_are_validated(): void
    {
        $this->save([...$this->details(), 'semesters' => [1 => [$this->row('A', 101)]]])->assertUnprocessable()->assertJsonValidationErrors('semesters.1.0.score');
        $this->save([...$this->details(), 'semesters' => [1 => [$this->row('A', 70, 'IP')]]])->assertUnprocessable()->assertJsonValidationErrors('semesters.1.0.score');
        $this->save([...$this->details(), 'semesters' => [1 => [$this->row('A', null, 'XX')]]])->assertUnprocessable()->assertJsonValidationErrors('semesters.1.0.special_code');
        // Thesis / internship style rows exist in Year 4 only.
        $this->save([...$this->details(), 'semesters' => [1 => [$this->row('Thesis', 80, null, ['is_special' => true])]]])->assertUnprocessable()->assertJsonValidationErrors('semesters.1.0.is_special');
        // An Associate record stops at semester 4.
        $this->save([...$this->details(['degree' => 'Associate']), 'semesters' => [5 => [$this->row('A', 80)]]])->assertUnprocessable()->assertJsonValidationErrors('semesters');
        $this->save([...$this->details(['degree' => 'Associate']), 'paid_semesters' => [5]])->assertUnprocessable()->assertJsonValidationErrors('paid_semesters.0');
    }

    public function test_a_retake_keeps_the_original_slot_and_removing_it_brings_the_old_attempt_back(): void
    {
        $r = $this->save([...$this->details(), 'semesters' => [1 => [$this->row('First', 80), $this->row('Second', 40), $this->row('Third', 80)]]])->assertCreated();
        $id = $r->json('data.id');
        $second = $r->json('data.semesters.1.1');

        // The retake is sent in a different place and with another title; it still takes the original's slot and title.
        $retake = ['retake_of_id' => $second['id'], 'title' => 'Renamed', 'credits' => 3, 'score' => 60];
        $rows = [$r->json('data.semesters.1.0'), $r->json('data.semesters.1.2')];
        $r = $this->save([...$this->details(), 'semesters' => [1 => [$rows[0], $retake, $rows[1]]]], $id)->assertOk();

        $this->assertSame(['First', 'Second', 'Third'], array_column($r->json('data.semesters.1'), 'title'));
        $this->assertSame([1, 1], CertificateSubjectResult::where('title', 'Second')->pluck('position')->all()); // old and new attempt share the slot

        // Sending the old attempt back as the row removes the retake.
        $latest = $r->json('data.semesters.1.1');
        $old = $latest['history'][0];
        $back = ['id' => $old['id'], 'title' => 'Second', 'credits' => 3, 'score' => 40];
        $r = $this->save([...$this->details(), 'semesters' => [1 => [$r->json('data.semesters.1.0'), $back, $r->json('data.semesters.1.2')]]], $id)->assertOk();
        $this->assertEquals(40, $r->json('data.semesters.1.1.score'));
        $this->assertSame(3, CertificateSubjectResult::count());
    }

    public function test_removing_a_row_removes_its_history_and_a_stale_row_is_refused(): void
    {
        $r = $this->save([...$this->details(), 'semesters' => [1 => [$this->row('Math', 40)]]])->assertCreated();
        $id = $r->json('data.id');
        $first = $r->json('data.semesters.1.0');
        $this->save([...$this->details(), 'semesters' => [1 => [['retake_of_id' => $first['id'], 'title' => 'Math', 'score' => 80]]]], $id)->assertOk();

        // The old row is no longer the latest: sending it as an update is out of date.
        $this->save([...$this->details(), 'semesters' => [1 => [$first, ['retake_of_id' => $first['id'], 'title' => 'x', 'score' => 1]]]], $id)->assertUnprocessable();

        $this->save([...$this->details(), 'semesters' => [1 => []]], $id)->assertOk()->assertJsonCount(0, 'data.semesters');
        $this->assertSame(0, CertificateSubjectResult::count());
    }

    // ---- Load from setup ------------------------------------------------------------------------------------

    public function test_subjects_can_be_loaded_from_setup_by_typed_major_degree_and_batch(): void
    {
        $major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => Faculty::create(['code' => 'F', 'name_en' => 'Science'])->id]);
        $bach = DegreeType::where('code', 'BACH')->first();
        $b20 = Batch::create(['code' => 'B20', 'name_en' => 'Batch 20', 'start_year' => 2020]);
        $b24 = Batch::create(['code' => 'B24', 'name_en' => 'Batch 24', 'start_year' => 2024]);
        $make = fn (array $o) => CurriculumSubject::create(['major_id' => $major->id, 'degree_type_id' => $bach->id, 'semester' => 'Y1S1', 'semester_no' => 1, ...$o]);
        $make(['code' => 'MTH', 'name_en' => 'Maths', 'display_order' => 2, 'credits' => 3]);
        $make(['code' => 'ENG', 'name_en' => 'English', 'display_order' => 1, 'credits' => 2]);
        $make(['code' => 'OLD', 'name_en' => 'Old syllabus', 'display_order' => 3, 'to_batch_id' => $b20->id, 'from_batch_id' => $b20->id]);
        $make(['code' => 'NEW', 'name_en' => 'New syllabus', 'display_order' => 4, 'from_batch_id' => $b24->id]);

        $q = fn (array $o) => '/api/certificate-records/setup-subjects?'.http_build_query(['semester' => 1, 'major' => 'computer science', 'degree' => 'Bachelor', 'batch' => 'B20', ...$o]);
        $titles = fn ($r) => array_column($r->json('data'), 'code');

        $this->assertSame(['ENG', 'MTH', 'OLD'], $titles($this->actingAs($this->admin)->getJson($q([]))->assertOk())); // display order, batch range applied
        $this->assertSame(['ENG', 'MTH', 'NEW'], $titles($this->actingAs($this->admin)->getJson($q(['batch' => 'B24']))));
        $r = $this->actingAs($this->admin)->getJson($q(['semester' => 2]))->assertOk();
        $this->assertSame([], $r->json('data'));
        $this->assertNotNull($r->json('message'));
        $this->assertNotNull($this->actingAs($this->admin)->getJson($q(['major' => 'Unknown']))->json('message'));
    }
}
