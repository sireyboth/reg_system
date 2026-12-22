<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Province;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** A new certificate record starts from the student already in the system, without academic year, scores or registers. */
class CertificatePrefillFromStudentTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function student(array $over = []): Student
    {
        $faculty = Faculty::create(['name_en' => 'Business']);

        return Student::factory()->create([
            'student_code' => '0022909',
            'batch_id' => Batch::firstOrCreate(['code' => 'B22'], ['name_en' => 'Batch 22'])->id,
            'degree_type_id' => DegreeType::where('code', 'BACH')->value('id'),
            'major_id' => Major::create(['name_en' => 'Accounting', 'faculty_id' => $faculty->id])->id,
            'name_en' => 'Man Tujsina', 'name_kh' => 'ម៉ាន តុចស៊ីណា', 'gender' => 'F', 'date_of_birth' => '2003-03-30',
            'nationality' => 'Khmer', 'academic_year' => '2022-2026',
            'place_of_birth_en' => 'Kandal', 'place_of_birth_kh' => 'ខេត្តកណ្ដាល',
            'current_address_en' => 'Phnom Penh', 'current_address_kh' => 'ភ្នំពេញ',
            ...$over,
        ]);
    }

    private function lookup(string $code)
    {
        return $this->actingAs($this->admin)->getJson('/api/certificate-records/from-student?student_code='.$code);
    }

    public function test_the_details_come_from_the_student_but_not_academic_year_scores_or_registers(): void
    {
        $this->student();
        $kandal = Province::where('code', 'KANDAL')->firstOrFail();

        $data = $this->lookup('0022909')->assertOk()->json('data');

        $this->assertSame('Man', $data['en_surname']);
        $this->assertSame('Tujsina', $data['en_given_name']);
        $this->assertSame('ម៉ាន', $data['kh_surname']);
        $this->assertSame('តុចស៊ីណា', $data['kh_given_name']);
        $this->assertSame('F', $data['gender']);
        $this->assertSame('2003-03-30', $data['date_of_birth']);
        $this->assertSame(['B22', 'Accounting', 'Bachelor'], [$data['batch'], $data['major'], $data['degree']]);
        $this->assertSame($kandal->id, $data['place_of_birth_province_id']); // matched by the English name, without "Province"
        foreach (['academic_year', 'paid_semesters', 'semesters', 'in_register_in', 'in_register_out'] as $never) {
            $this->assertArrayNotHasKey($never, $data);
        }
    }

    public function test_a_place_that_is_no_province_becomes_other_with_both_texts(): void
    {
        $this->student(['place_of_birth_en' => 'Paris, France', 'place_of_birth_kh' => 'ប៉ារីស បារាំង']);

        $data = $this->lookup('0022909')->assertOk()->json('data');

        $this->assertNull($data['place_of_birth_province_id']);
        $this->assertSame(['Paris, France', 'ប៉ារីស បារាំង'], [$data['place_of_birth_other_en'], $data['place_of_birth_other_kh']]);
    }

    public function test_an_id_that_is_not_a_student_gives_nothing_and_the_form_is_typed_by_hand(): void
    {
        $this->lookup('0000001')->assertOk()->assertJsonPath('data', null);
    }

    public function test_the_padded_id_is_matched_exactly(): void
    {
        $this->student();

        // Leading zeros are part of the ID (CLAUDE.md): 22909 is a different ID from 0022909.
        $this->lookup('22909')->assertOk()->assertJsonPath('data', null);
    }

    public function test_it_needs_a_signed_in_user_with_the_create_permission(): void
    {
        $this->getJson('/api/certificate-records/from-student?student_code=0022909')->assertUnauthorized();
    }
}
