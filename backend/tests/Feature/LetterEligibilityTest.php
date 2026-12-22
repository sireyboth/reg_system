<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Province;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** A certificate letter is only numbered when the Certificates rules allow that document (degree, payment, áž‚áž›áŸ‹áž”áž‰áŸ’áž‡áž¸). */
class LetterEligibilityTest extends TestCase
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
        Major::create(['name_en' => 'Accounting', 'name_kh' => 'áž‚ážŽáž“áŸáž™áŸ’áž™', 'faculty_id' => Faculty::create(['name_en' => 'Business'])->id]);
    }

    private function record(array $over = []): int
    {
        return $this->actingAs($this->admin)->postJson('/api/certificate-records', [
            'student_code' => '0014003', 'en_surname' => 'Man', 'en_given_name' => 'Tujsina', 'kh_surname' => 'áž˜áŸ‰áž¶áž“', 'kh_given_name' => 'ážáž»áž…ážŸáŸŠáž¸ážŽáž¶',
            'gender' => 'F', 'date_of_birth' => '2003-03-30', 'nationality' => 'Khmer',
            'place_of_birth_province_id' => Province::where('code', 'KANDAL')->value('id'),
            'current_address_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'),
            'batch' => 'B22', 'major' => 'Accounting', 'degree' => 'Bachelor', 'academic_year' => '2022-2026',
            'paid_semesters' => [1, 2, 3], 'in_register_in' => true, ...$over,
        ])->assertCreated()->json('data.id');
    }

    private function take(int $recordId, array $over = [])
    {
        return $this->actingAs($this->admin)->postJson('/api/letters', [
            'letter_type' => 'status_certification', 'certificate_record_id' => $recordId, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Kieng Rotana, Ph.D.', 'signer_name_kh' => 'áž”ážŽáŸ’ážŒáž·áž áž€áŸ€áž„ ážšážáž“áž¶', ...$over,
        ]);
    }

    public function test_an_eligible_student_gets_the_number(): void
    {
        $this->take($this->record())->assertCreated();
    }

    public function test_a_student_not_ticked_in_the_register_is_refused_and_burns_no_number(): void
    {
        $this->take($this->record(['in_register_in' => false]))->assertUnprocessable()->assertJsonValidationErrors('letter_type');
        $this->assertDatabaseCount('letters', 0);
    }

    public function test_a_student_whose_semester_is_unpaid_is_refused(): void
    {
        // Foundation needs Y1S1 and Y1S2 paid (and passed); nothing is paid here.
        $response = $this->take($this->record(['paid_semesters' => []]), ['letter_type' => 'foundation'])->assertUnprocessable();
        $this->assertStringContainsString('must both be paid', $response->json('errors.letter_type.0'));
    }

    public function test_a_professional_certificate_is_only_for_its_own_degree(): void
    {
        $this->take($this->record(), ['letter_type' => 'pro_certificate_aa'])->assertUnprocessable()->assertJsonValidationErrors('letter_type');
    }

    public function test_a_copy_follows_the_document_it_copies(): void
    {
        $this->take($this->record(['paid_semesters' => []]), ['letter_type' => 'copy', 'copy_of_type' => 'status_certification'])->assertUnprocessable();
        $this->take($this->record(['student_code' => '0014004']), ['letter_type' => 'copy', 'copy_of_type' => 'status_certification'])->assertCreated();
    }
}

