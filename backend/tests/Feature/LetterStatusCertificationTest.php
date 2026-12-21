<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Letter;
use App\Models\Major;
use App\Models\Province;
use App\Models\User;
use App\Services\Letters\KhmerCalendar;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Student Status Certification print: every printed line, the frozen snapshot, and the temporary current-year rule. */
class LetterStatusCertificationTest extends TestCase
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
        Major::create(['name_en' => 'Accounting', 'name_kh' => 'គណនេយ្យ', 'faculty_id' => Faculty::create(['name_en' => 'Business'])->id]);
    }

    private function details(array $over = []): array
    {
        return [
            'student_code' => '0014003', 'en_surname' => 'Man', 'en_given_name' => 'Tujsina', 'kh_surname' => 'ម៉ាន', 'kh_given_name' => 'តុចស៊ីណា',
            'gender' => 'F', 'date_of_birth' => '2003-03-30', 'nationality' => 'Khmer',
            'place_of_birth_province_id' => Province::where('code', 'KANDAL')->value('id'),
            'current_address_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'),
            'batch' => 'B22', 'major' => 'Accounting', 'degree' => 'Bachelor', 'academic_year' => '2022-2026', ...$over,
        ];
    }

    private function record(array $paid, array $over = []): int
    {
        return $this->actingAs($this->admin)->postJson('/api/certificate-records', [...$this->details($over), 'paid_semesters' => $paid, 'in_register_in' => true])
            ->assertCreated()->json('data.id');
    }

    private function body(int $recordId, array $over = []): array
    {
        return ['letter_type' => 'status_certification', 'certificate_record_id' => $recordId, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Kieng Rotana, Ph.D.', 'signer_name_kh' => 'បណ្ឌិត កៀង រតនា', 'issue_date' => '2026-10-17', ...$over];
    }

    /** The sample letter: number 1280/26, issued 2026-10-17. */
    private function letter(int $recordId, array $over = []): Letter
    {
        $letter = Letter::findOrFail($this->actingAs($this->admin)->postJson('/api/letters', $this->body($recordId, $over))->assertCreated()->json('data.id'));
        $letter->update(['number' => 1280, 'year' => 2026]);

        return $letter->refresh();
    }

    private function url(Letter $l, string $suffix = ''): string
    {
        return "/api/letters/{$l->id}/status-certification{$suffix}";
    }

    public function test_every_printed_line_matches_the_layout(): void
    {
        $letter = $this->letter($this->record(range(1, 8)));
        $this->assertSame(4, $letter->status_year); // defaults to the student's current year

        $r = $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk();

        $r->assertJsonPath('data.lines.number', 'លេខ: ១២៨០/២៦ ស.វ/ក.ស');
        $r->assertJsonPath('data.person.name_kh', 'ម៉ាន តុចស៊ីណា')->assertJsonPath('data.person.name_en', 'MAN TUJSINA');
        $r->assertJsonPath('data.person.sex_kh', 'ស្រី')->assertJsonPath('data.person.sex_en', 'Female');
        $r->assertJsonPath('data.person.student_code', '0014003');
        $r->assertJsonPath('data.lines.kh_dob', 'ថ្ងៃទី៣០ ខែមីនា ឆ្នាំ២០០៣')->assertJsonPath('data.lines.en_dob', 'March 30, 2003');
        $kandal = Province::where('code', 'KANDAL')->first();
        $r->assertJsonPath('data.person.place_of_birth_kh', $kandal->display_kh)->assertJsonPath('data.person.place_of_birth_en', $kandal->display_en);
        $r->assertJsonPath('data.person.current_address_en', Province::where('code', 'PHNOM_PENH')->first()->display_en);
        $r->assertJsonPath('data.lines.kh_paragraph', 'ជានិស្សិតកំពុងសិក្សាថ្នាក់ **បរិញ្ញាបត្រ** ឯកទេស **គណនេយ្យ** ឆ្នាំទី៤ ឆមាសទី២ ឆ្នាំសិក្សា ២០២៥-២០២៦ នៅ **សាកលវិទ្យាល័យវេស្ទើន** ពិតប្រាកដមែន។');
        $r->assertJsonPath('data.lines.en_paragraph', "is currently pursuing year 4, semester 2 **Bachelor's Degree**, majoring in **Accounting**, 2025-2026, at **WESTERN UNIVERSITY**.");
        $r->assertJsonPath('data.lines.lunar_date', 'ថ្ងៃសៅរ៍ ៦កើត ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ព.ស.២៥៧០');
        $r->assertJsonPath('data.lines.kh_issue_date', 'រាជធានីភ្នំពេញ ថ្ងៃទី១៧ ខែតុលា ឆ្នាំ២០២៦')->assertJsonPath('data.lines.en_issue_date', 'Phnom Penh, October 17, 2026');
        $r->assertJsonPath('data.content.signer_name_kh', 'បណ្ឌិត កៀង រតនា')->assertJsonPath('data.signer_position_name', 'President');
    }

    public function test_the_lunar_date_of_2026_10_17(): void
    {
        $this->assertSame('ថ្ងៃសៅរ៍ ៦កើត ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ព.ស.២៥៧០', KhmerCalendar::lunarDate('2026-10-17'));
    }

    public function test_semester_is_the_paid_one_within_the_year_and_associate_is_worded_correctly(): void
    {
        // Paid through Y2S1: year 2, semester 1.
        $letter = $this->letter($this->record([1, 2, 3], ['degree' => 'Associate']));
        $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk()
            ->assertJsonPath('data.content.year', 2)->assertJsonPath('data.content.semester', 1)->assertJsonPath('data.content.academic_year', '2023-2024')
            ->assertJsonPath('data.content.degree_kh', 'បរិញ្ញាបត្ររង')->assertJsonPath('data.content.degree_en', 'Associate');
    }

    public function test_the_snapshot_does_not_change_after_the_record_is_edited_and_refresh_rebuilds_it(): void
    {
        $id = $this->record(range(1, 8));
        $letter = $this->letter($id);
        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertOk()->assertJsonPath('data.frozen', true);
        $before = $letter->refresh()->snap_status;
        $this->assertNotNull($letter->printed_at);

        // The record, the Khmer major and the letter's issue date are all edited after printing.
        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", $this->details(['major' => 'Marketing', 'academic_year' => '2020-2024', 'degree' => 'Associate']))->assertOk();
        Major::where('name_en', 'Accounting')->update(['name_kh' => 'ផ្សេង']);
        $letter->update(['issue_date' => '2027-01-01']);

        $r = $this->actingAs($this->admin)->getJson($this->url($letter))->assertOk();
        $r->assertJsonPath('data.frozen', true)->assertJsonPath('data.content.academic_year', '2025-2026')->assertJsonPath('data.content.degree_en', "Bachelor's")
            ->assertJsonPath('data.content.major_kh', 'គណនេយ្យ')->assertJsonPath('data.lines.lunar_date', 'ថ្ងៃសៅរ៍ ៦កើត ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ព.ស.២៥៧០');
        $this->assertSame($before, $letter->refresh()->snap_status);
        // A second print changes nothing.
        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertOk();
        $this->assertSame($before, $letter->refresh()->snap_status);
    }

    public function test_corrections_typed_on_the_page_are_saved_and_missing_values_block_the_print(): void
    {
        // No 4-digit year anywhere and no Khmer major: nothing is guessed.
        $id = $this->record(range(1, 8), ['academic_year' => 'Foundation', 'batch' => 'B22', 'major' => 'Astronomy']);
        $letter = $this->letter($id);

        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'))->assertUnprocessable()->assertJsonValidationErrors(['academic_year', 'major_kh']);
        $this->assertNull($letter->refresh()->snap_status);

        $this->actingAs($this->admin)->postJson($this->url($letter, '/print'), ['academic_year' => '2025-2026', 'major_kh' => 'តារាសាស្ត្រ', 'lunar_date' => 'ថ្ងៃសៅរ៍ ៧កើត'])->assertOk()
            ->assertJsonPath('data.content.academic_year', '2025-2026')->assertJsonPath('data.content.lunar_date', 'ថ្ងៃសៅរ៍ ៧កើត');
    }

    public function test_a_year_that_is_not_the_current_year_is_refused(): void
    {
        $id = $this->record(range(1, 8)); // current year is 4
        $this->actingAs($this->admin)->postJson('/api/letters', $this->body($id, ['status_year' => 3]))
            ->assertUnprocessable()->assertJsonValidationErrors(['status_year']);
        $this->assertSame(0, Letter::count()); // no number was taken
        $this->actingAs($this->admin)->postJson('/api/letters', $this->body($id, ['status_year' => 9]))->assertUnprocessable();
        $this->actingAs($this->admin)->postJson('/api/letters', $this->body($id, ['status_year' => 4]))->assertCreated()->assertJsonPath('data.status_year', 4);
    }

    public function test_nothing_can_be_certified_while_the_first_semester_is_unpaid(): void
    {
        $id = $this->record([]);
        $this->actingAs($this->admin)->postJson('/api/letters', $this->body($id))->assertUnprocessable()->assertJsonValidationErrors(['status_year']);
    }
}
