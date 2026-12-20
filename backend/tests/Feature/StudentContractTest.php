<?php

namespace Tests\Feature;

use App\Models\AcademicYear;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\StudentContract;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class StudentContractTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private Student $student;

    private AcademicYear $year;

    protected function setUp(): void
    {
        parent::setUp();
        config(['students.docs_disk' => 'local']);
        Storage::fake('local');

        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $this->student = Student::create([
            'student_code' => '0015404', 'batch_id' => Batch::create(['code' => 'B21', 'name_en' => 'B21'])->id,
            'name_kh' => 'ឆាយ ម៉េងហុង', 'name_en' => 'CHHAY MENGHONG', 'gender' => 'M', 'date_of_birth' => '2006-12-18',
            'shift_id' => Shift::where('code', 'MOR')->value('id'), 'major_id' => $major->id, 'phone' => '0976181225',
            'campus_id' => Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork', 'name_kh' => 'ទួលគោក'])->id, 'status' => 'new',
        ]);
        $this->year = AcademicYear::create(['code' => '2025-2026', 'name_en' => '2025-2026']);
    }

    private function admin(): User
    {
        return User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function form(array $overrides = []): array
    {
        return [
            'student_id' => $this->student->id,
            'academic_year_id' => $this->year->id,
            'year_level' => 4,
            'semester' => 1,
            'phone' => '0976181225',
            'contract_date' => '2026-12-17',
            'acknowledgement' => 'Stopped studying in batch 21.',
            'promise' => 'Come back with batch 24 in April 2027.',
            ...$overrides,
        ];
    }

    private function create(array $overrides = [])
    {
        return $this->actingAs($this->admin())->post('/api/digital-docs/contracts', $this->form($overrides), ['Accept' => 'application/json']);
    }

    public function test_admin_makes_a_contract_from_the_student_record(): void
    {
        $this->actingAs($this->admin())->getJson("/api/digital-docs/contracts/student/{$this->student->id}")
            ->assertOk()->assertJsonPath('data.name_kh', 'ឆាយ ម៉េងហុង')->assertJsonPath('data.campus.name_kh', 'ទួលគោក')->assertJsonCount(0, 'data.contracts');

        $id = $this->create(['score_record' => UploadedFile::fake()->create('scores.pdf', 300, 'application/pdf')])
            ->assertCreated()
            ->assertJsonPath('data.student.batch.code', 'B21')
            ->assertJsonPath('data.attachment.name', 'scores.pdf')
            ->json('data.id');

        $contract = StudentContract::findOrFail($id);
        $this->assertSame(sprintf('CT-%s-%05d', now()->format('Y'), $id), $contract->reference);
        Storage::disk('local')->assertExists($contract->attachment_path);

        $this->getJson("/api/digital-docs/contracts/{$id}")->assertOk()->assertJsonPath('data.promise', 'Come back with batch 24 in April 2027.');
        $this->get("/api/digital-docs/contracts/{$id}/attachment")->assertOk();
        $this->getJson('/api/digital-docs/contracts')->assertOk()->assertJsonPath('counts.total', 1);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentContract', 'record_id' => $id, 'event' => 'created']);
    }

    public function test_the_printed_details_do_not_change_when_the_student_record_is_corrected(): void
    {
        $id = $this->create()->assertCreated()->json('data.id');
        $this->student->update(['name_en' => 'CHHAY MENG HONG']);

        $this->getJson("/api/digital-docs/contracts/{$id}")->assertJsonPath('data.student.name_en', 'CHHAY MENGHONG');
    }

    public function test_score_record_is_optional_but_must_be_a_pdf_or_image(): void
    {
        $this->create(['score_record' => UploadedFile::fake()->create('notes.docx', 50, 'application/msword')])
            ->assertUnprocessable()->assertJsonValidationErrors('score_record');
        $this->create(['acknowledgement' => '', 'promise' => ''])->assertUnprocessable()->assertJsonValidationErrors(['acknowledgement', 'promise']);
        $this->create()->assertCreated()->assertJsonPath('data.attachment', null);
    }

    public function test_one_contract_per_student_id_unless_a_special_case(): void
    {
        $this->create()->assertCreated();

        // Same student ID in another registration (re-joiner in a new batch) still counts.
        $rejoined = $this->student->replicate();
        $rejoined->batch_id = Batch::create(['code' => 'B24', 'name_en' => 'B24'])->id;
        $rejoined->save();

        $this->create(['student_id' => $rejoined->id])->assertUnprocessable()->assertJsonValidationErrors('special_reason');
        $this->getJson("/api/digital-docs/contracts/student/{$rejoined->id}")->assertJsonCount(1, 'data.contracts');

        $this->create(['student_id' => $rejoined->id, 'special_reason' => 'Re-joined batch 24; new terms agreed.'])
            ->assertCreated()->assertJsonPath('data.is_special', true);
        $this->getJson('/api/digital-docs/contracts')->assertJsonPath('counts.special', 1)->assertJsonPath('counts.total', 2);
    }

    public function test_delete_removes_the_file(): void
    {
        $id = $this->create(['score_record' => UploadedFile::fake()->image('scores.jpg')])->json('data.id');
        $path = StudentContract::findOrFail($id)->attachment_path;

        $this->deleteJson("/api/digital-docs/contracts/{$id}")->assertNoContent();
        Storage::disk('local')->assertMissing($path);
        // Gone, so the student may get a normal contract again.
        $this->create()->assertCreated()->assertJsonPath('data.is_special', false);
    }

    public function test_staff_without_permission_is_refused(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->getJson('/api/digital-docs/contracts')->assertForbidden();
        $this->actingAs($staff)->postJson('/api/digital-docs/contracts', $this->form())->assertForbidden();
        $this->actingAs($staff)->getJson("/api/digital-docs/contracts/student/{$this->student->id}")->assertForbidden();
        $this->assertSame(0, StudentContract::count());
    }

    /** Every text in the downloaded .xlsx (inline or shared strings). */
    private function xlsxText($response): string
    {
        $zip = new \ZipArchive;
        $this->assertTrue($zip->open($response->baseResponse->getFile()->getPathname()));
        $text = ($zip->getFromName('xl/sharedStrings.xml') ?: '').($zip->getFromName('xl/worksheets/sheet1.xml') ?: '');
        $zip->close();

        return html_entity_decode($text, ENT_QUOTES);
    }

    public function test_export_the_contracts_as_excel(): void
    {
        $this->create(['score_record' => UploadedFile::fake()->create('scores.pdf', 100, 'application/pdf')])->assertCreated();

        $response = $this->get('/api/digital-docs/contracts/export')->assertOk()->assertDownload();
        $text = $this->xlsxText($response);
        foreach (['Contract no.', '0015404', 'CHHAY MENGHONG', 'ឆាយ ម៉េងហុង', 'Come back with batch 24 in April 2027.', 'scores.pdf', '2025-2026'] as $expected) {
            $this->assertStringContainsString($expected, $text);
        }
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentContractExport', 'event' => 'exported']);

        // "Special cases" tab: none yet, so only the header row.
        $this->assertStringNotContainsString('0015404', $this->xlsxText($this->get('/api/digital-docs/contracts/export?special=1')));

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->get('/api/digital-docs/contracts/export')->assertForbidden();
    }
}
