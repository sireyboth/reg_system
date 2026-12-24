<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\CertificateRecord;
use App\Models\Faculty;
use App\Models\Letter;
use App\Models\Major;
use App\Models\Province;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Provisional Certificate print: every printed line, the exam date, the frozen snapshot and the refusals. */
class LetterProvisionalTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $tk;

    protected function setUp(): void
    {
        parent::setUp();
        // Eligibility (paid, passed, register) is CertificateEligibility's own tests; here only the paper matters.
        $this->allowEveryDocument();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->tk = Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork']);
        Major::create(['name_en' => 'Architecture', 'name_kh' => 'ស្ថាបត្យកម្ម', 'faculty_id' => Faculty::create(['name_en' => 'Engineering'])->id]);
    }

    private function record(array $over = []): CertificateRecord
    {
        return CertificateRecord::create([
            'student_code' => '0021111', 'en_surname' => 'Koeutda', 'en_given_name' => 'Sotheadet', 'kh_surname' => 'កើតដា', 'kh_given_name' => 'សុធាដេត',
            'gender' => 'M', 'date_of_birth' => '2002-11-16', 'nationality' => 'Khmer',
            'place_of_birth_province_id' => Province::where('code', 'KANDAL')->value('id'),
            'current_address_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'),
            'batch' => 'B22', 'major' => 'Architecture', 'degree' => 'Bachelor', 'academic_year' => '2022-2026',
            'exam_date' => '2026-01-24', ...$over,
        ]);
    }

    /** The sample letter: number 1289/26, issued 2026-10-17. */
    private function letter(CertificateRecord $record, string $type = 'pro_certificate_ba', int $number = 1289): Letter
    {
        $id = $this->actingAs($this->admin)->postJson('/api/letters', [
            'letter_type' => $type, 'certificate_record_id' => $record->id, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Kieng Rotana, Ph.D.', 'signer_name_kh' => 'បណ្ឌិត កៀង រតនា', 'issue_date' => '2026-10-17',
        ])->assertCreated()->json('data.id');
        $letter = Letter::findOrFail($id);
        $letter->update(['number' => $number, 'year' => 2026]);

        return $letter->refresh();
    }

    private function url(Letter $l, string $suffix = ''): string
    {
        return "/api/letters/{$l->id}/provisional{$suffix}";
    }

    public function test_every_printed_line_matches_the_layout(): void
    {
        $letter = $this->letter($this->record());

        $r = $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk();

        $r->assertJsonPath('data.lines.number', 'លេខ: ១២៨៩/២៦ ស.វ/ក.ស');
        $r->assertJsonPath('data.person.name_kh', 'កើតដា សុធាដេត')->assertJsonPath('data.person.name_en', 'KOEUTDA SOTHEADET');
        $r->assertJsonPath('data.person.sex_kh', 'ប្រុស')->assertJsonPath('data.person.sex_en', 'Male');
        $r->assertJsonPath('data.lines.kh_dob', 'ថ្ងៃទី១៦ ខែវិច្ឆិកា ឆ្នាំ២០០២')->assertJsonPath('data.lines.en_dob', 'November 16, 2002');
        $r->assertJsonPath('data.lines.kh_paragraph', 'បានបំពេញគ្រប់លក្ខខណ្ឌជាស្ថាពរ របស់សាកលវិទ្យាល័យ ដើម្បីទទួលសញ្ញាបត្រ **បរិញ្ញាបត្រ** ឯកទេស **ស្ថាបត្យកម្ម** ។');
        $r->assertJsonPath('data.lines.en_paragraph', "has successfully fulfilled all the requirements of the university to be awarded the **Bachelor's Degree**, majoring in **Architecture**.");
        $r->assertJsonPath('data.lines.kh_exam', 'សម័យប្រឡង ថ្ងៃទី២៤ ខែមករា ឆ្នាំ២០២៦')->assertJsonPath('data.lines.en_exam', 'Date of comprehensive exam: January 24, 2026');
        $r->assertJsonPath('data.lines.lunar_date', 'ថ្ងៃសៅរ៍ ៦កើត ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ព.ស.២៥៧០');
        $r->assertJsonPath('data.lines.kh_issue_date', 'រាជធានីភ្នំពេញ ថ្ងៃទី១៧ ខែតុលា ឆ្នាំ២០២៦')->assertJsonPath('data.lines.en_issue_date', 'Phnom Penh, October 17, 2026');
        $r->assertJsonPath('data.signer_title.en', 'PRESIDENT')->assertJsonPath('data.content.signer_name_kh', 'បណ្ឌិត កៀង រតនា')->assertJsonPath('data.frozen', false);
    }

    public function test_an_associate_letter_says_associate(): void
    {
        $letter = $this->letter($this->record(['degree' => 'Associate']), 'pro_certificate_aa');

        $r = $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk();
        $r->assertJsonPath('data.content.degree_kh', 'បរិញ្ញាបត្ររង');
        $this->assertStringContainsString('**Associate Degree**', $r->json('data.lines.en_paragraph'));
    }

    public function test_the_snapshot_does_not_change_after_the_record_is_edited_and_refresh_rebuilds_it(): void
    {
        $record = $this->record();
        $letter = $this->letter($record);
        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertOk()->assertJsonPath('data.frozen', true);
        $before = $letter->refresh()->snap_provisional;
        $this->assertNotNull($letter->printed_at);
        $this->assertSame('2026-01-24', $before['exam_date']);

        $record->update(['exam_date' => '2026-02-01']);
        $letter->update(['issue_date' => '2027-01-01']);

        $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk()->assertJsonPath('data.frozen', true)
            ->assertJsonPath('data.lines.en_exam', 'Date of comprehensive exam: January 24, 2026');
        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertOk();
        $this->assertSame($before, $letter->refresh()->snap_provisional);

        $this->actingAs($this->admin)->postJson($this->url($letter, '/refresh'))->assertOk()
            ->assertJsonPath('data.lines.en_exam', 'Date of comprehensive exam: February 1, 2026');
    }

    public function test_a_missing_exam_date_or_khmer_major_blocks_the_print_until_typed(): void
    {
        $letter = $this->letter($this->record(['exam_date' => null, 'major' => 'Astronomy']));

        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertUnprocessable()->assertJsonValidationErrors(['exam_date', 'major_kh']);
        $this->assertNull($letter->refresh()->snap_provisional);

        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'), ['exam_date' => '2026-01-24', 'major_kh' => 'តារាសាស្ត្រ'])->assertOk()
            ->assertJsonPath('data.lines.en_exam', 'Date of comprehensive exam: January 24, 2026')->assertJsonPath('data.lines.kh_paragraph', fn ($v) => str_contains($v, '**តារាសាស្ត្រ**'));
    }

    public function test_it_only_prints_for_a_pro_certificate_letter_that_is_not_cancelled(): void
    {
        $record = $this->record();
        $transcript = $this->letter($record, 'transcript', 1288);
        $this->actingAs($this->admin)->getJson($this->url($transcript))->assertUnprocessable()->assertJsonValidationErrors('letter');

        $letter = $this->letter($record);
        $letter->update(['status' => 'cancelled']);
        $this->actingAs($this->admin)->getJson($this->url($letter))->assertUnprocessable()->assertJsonValidationErrors('letter');
    }

    public function test_a_done_certificate_cannot_be_refreshed_and_a_guest_cannot_print(): void
    {
        $letter = $this->letter($this->record());
        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertOk();
        $letter->update(['status' => 'done']);
        $this->actingAs($this->admin)->postJson($this->url($letter, '/refresh'))->assertUnprocessable()->assertJsonValidationErrors('status');

        $this->app['auth']->forgetGuards();
        $this->getJson($this->url($letter))->assertUnauthorized();
    }

    public function test_an_exam_date_typed_on_the_print_page_is_kept_before_the_first_print(): void
    {
        $record = $this->record(['exam_date' => null]);
        $letter = $this->letter($record);

        $this->actingAs($this->admin)->putJson($this->url($letter, '/exam-date'), ['exam_date' => '2026-01-24'])->assertNoContent();
        $this->assertSame('2026-01-24', $record->refresh()->exam_date->toDateString());
        $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk()->assertJsonPath('data.content.exam_date', '2026-01-24');
        $this->actingAs($this->admin)->putJson($this->url($letter, '/exam-date'), ['exam_date' => 'soon'])->assertUnprocessable()->assertJsonValidationErrors('exam_date');
    }

    public function test_the_exam_date_is_saved_on_the_record(): void
    {
        $record = $this->record(['exam_date' => null]);
        $body = ['student_code' => '0021111', 'en_surname' => 'Koeutda', 'degree' => 'Bachelor'];

        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$record->id}", [...$body, 'exam_date' => '2026-01-24'])->assertOk()->assertJsonPath('data.exam_date', '2026-01-24');
        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$record->id}", [...$body, 'exam_date' => 'not a date'])->assertUnprocessable()->assertJsonValidationErrors('exam_date');
        // Clearing it is allowed: only the print asks for it.
        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$record->id}", [...$body, 'exam_date' => null])->assertOk()->assertJsonPath('data.exam_date', null);
    }
}
