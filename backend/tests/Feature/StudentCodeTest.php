<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\CertificateRecord;
use App\Models\DegreeType;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamSubject;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Students\StudentSignIn;
use App\Support\StudentCode;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use PHPUnit\Framework\Attributes\DataProvider;
use Tests\TestCase;

/** A student ID typed (or read from Excel) without its leading 00 is the same ID: 26712 = 0026712. */
class StudentCodeTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        Campus::create(['code' => 'MAIN', 'name_en' => 'Main Campus']);
        Batch::create(['code' => 'G12', 'name_en' => 'Generation 12']);
        Intake::create(['code' => 'OCT26', 'name_en' => 'October 2026']);
    }

    private function payload(string $code): array
    {
        return [
            'student_code' => $code, 'batch_id' => Batch::value('id'), 'name_kh' => 'សុខ ដារ៉ា', 'name_en' => 'Sok Dara', 'gender' => 'M',
            'date_of_birth' => '2005-04-12', 'degree_type_id' => DegreeType::value('id'), 'shift_id' => Shift::value('id'),
            'major_id' => Major::value('id'), 'campus_id' => Campus::value('id'), 'intake_id' => Intake::value('id'),
            'status' => 'new', 'registered_at' => '2026-10-01',
        ];
    }

    public static function codes(): array
    {
        return [
            'five digits' => ['26712', '0026712'], 'six digits' => ['026712', '0026712'], 'complete' => ['0026712', '0026712'],
            'spaces' => [' 26712 ', '0026712'], 'letters are kept' => ['B1-0012', 'B1-0012'], 'too short is kept' => ['267', '267'],
            'longer is kept' => ['12345678', '12345678'], 'blank' => ['', ''],
        ];
    }

    #[DataProvider('codes')]
    public function test_the_rule(string $typed, string $expected): void
    {
        $this->assertSame($expected, StudentCode::normalize($typed));
    }

    public function test_the_student_form_adds_the_zeros_and_still_stops_a_duplicate(): void
    {
        $this->actingAs($this->admin)->postJson('/api/students', $this->payload('26712'))->assertCreated()->assertJsonPath('data.student_code', '0026712');

        foreach (['26712', '0026712'] as $code) {
            $this->postJson('/api/students', $this->payload($code))->assertUnprocessable()->assertJsonValidationErrors('student_code');
        }
        $this->postJson('/api/students', $this->payload('267'))->assertUnprocessable()->assertJsonPath('errors.student_code.0', StudentCode::TOO_SHORT);
        $this->postJson('/api/students', $this->payload('B1-0012'))->assertCreated()->assertJsonPath('data.student_code', 'B1-0012');

        $id = Student::where('student_code', '0026712')->value('id');
        $this->putJson("/api/students/{$id}", $this->payload('26713'))->assertOk()->assertJsonPath('data.student_code', '0026713');
    }

    public function test_a_deleted_student_still_blocks_the_id_typed_without_zeros(): void
    {
        Student::create($this->payload('0026712'))->delete();

        $this->actingAs($this->admin)->postJson('/api/students', $this->payload('26712'))->assertUnprocessable()->assertJsonValidationErrors('student_code');
    }

    public function test_an_excel_row_without_zeros_updates_the_student_and_a_new_short_id_is_refused(): void
    {
        Student::create($this->payload('0026712'));
        $csv = "Batch,Khmer Name,English Name,Sex,ID,Shift,Faculty,Majors / Skills,Campus,Y1S1\n"
            .'G12,សុខ ដារ៉ា,NEW NAME,M,26712,'.Shift::value('name_en').",Science,Computer Science,Main Campus,Active\n"
            .'G12,ចាន់ ធី,CHAN THY,F,267,'.Shift::value('name_en').",Science,Computer Science,Main Campus,Active\n";

        $this->actingAs($this->admin)->post('/api/students/import', [
            'file' => UploadedFile::fake()->createWithContent('list.csv', $csv), 'mode' => 'update', 'dry_run' => '0',
        ], ['Accept' => 'application/json'])->assertOk()->assertJsonPath('updated', 1)->assertJsonPath('created', 0)
            ->assertJsonPath('errors.0.messages.0', StudentCode::TOO_SHORT);

        $this->assertSame(['0026712' => 'NEW NAME'], Student::pluck('name_en', 'student_code')->all());
    }

    public function test_exam_payments_use_one_record_for_both_ways_of_typing(): void
    {
        $period = ExamPeriod::create(['campus_id' => Campus::value('id'), 'title' => 'Retake', 'start_date' => '2026-12-01', 'end_date' => '2026-12-05']);
        $add = fn (string $code, string $subject) => $this->actingAs($this->admin)->postJson("/api/exam-periods/{$period->id}/registrations", [
            'student_code' => $code, 'full_name' => 'Sok Dara', 'subject_id' => ExamSubject::create(['name_en' => $subject])->id,
        ]);

        $add('26712', 'Math')->assertCreated();
        $add('0026712', 'Law')->assertCreated();

        $candidate = ExamCandidate::sole();
        $this->assertSame('0026712', $candidate->student_code);
        $this->assertSame(2, $candidate->registrations()->count());
    }

    public function test_certificates_and_student_sign_in_accept_the_id_without_zeros(): void
    {
        Student::create($this->payload('0026712'));

        $this->actingAs($this->admin)->postJson('/api/certificate-records', ['student_code' => '26712', 'en_surname' => 'Sok'])->assertCreated();
        $this->assertSame('0026712', CertificateRecord::sole()->student_code);

        [$result, $account] = app(StudentSignIn::class)->attempt('26712', config('students.student_default_password'));
        $this->assertSame([StudentSignIn::OK, '0026712'], [$result, $account->student_code]);
    }
}
