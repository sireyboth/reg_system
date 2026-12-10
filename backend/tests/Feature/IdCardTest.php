<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class IdCardTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private Student $student;

    protected function setUp(): void
    {
        parent::setUp();
        Storage::fake('public');

        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $this->student = Student::create([
            'student_code' => 'ST0001', 'batch_id' => Batch::create(['code' => 'G12', 'name_en' => 'G12'])->id,
            'name_kh' => 'សុខ ដារ៉ា', 'name_en' => 'Sok Dara', 'gender' => 'M', 'date_of_birth' => '2005-04-12',
            'shift_id' => Shift::where('code', 'MOR')->value('id'), 'major_id' => $major->id,
            'campus_id' => Campus::create(['code' => 'MAIN', 'name_en' => 'Main'])->id, 'status' => 'new',
        ]);
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->image('me.jpg', 400, 500);
    }

    public function test_card_contains_only_the_printed_fields(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();

        $card = $this->actingAs($admin)->getJson('/api/id-cards?search=ST0001')
            ->assertOk()->json('data.0');

        $this->assertSame(
            ['id', 'student_code', 'name_en', 'name_kh', 'major', 'faculty', 'shift', 'campus', 'photo_url', 'qr_value', 'issue_date'],
            array_keys($card),
        );
        $this->assertSame('Science', $card['faculty']['name_en']);
        $this->assertSame('Main', $card['campus']['name_en']);
        $this->assertSame(now()->toDateString(), $card['issue_date']);
    }

    public function test_staff_without_permission_is_refused(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->getJson('/api/id-cards')->assertForbidden();
    }

    public function test_student_uploads_photo_with_student_id(): void
    {
        $this->post('/api/public/id-photo/upload', [
            'student_code' => 'ST0001', 'photo' => $this->photo(),
        ], ['Accept' => 'application/json'])->assertOk();

        $path = $this->student->refresh()->photo_path;
        $this->assertNotNull($path);
        Storage::disk('public')->assertExists($path);
    }

    public function test_lookup_shows_the_card_fields_for_review(): void
    {
        $card = $this->postJson('/api/public/id-photo/lookup', ['student_code' => 'st0001'])
            ->assertOk()->json('data');

        $this->assertSame('Sok Dara', $card['name_en']);
        $this->assertSame('សុខ ដារ៉ា', $card['name_kh']);
        $this->assertSame('Computer Science', $card['major']['name_en']);
        $this->assertSame('Science', $card['faculty']['name_en']);
        $this->assertSame('Main', $card['campus']['name_en']);
        $this->assertNotNull($card['shift']);
        $this->assertSame('ST0001', $card['qr_value']);
        $this->assertSame(now()->toDateString(), $card['issue_date']);
        $this->assertArrayNotHasKey('date_of_birth', $card);
    }

    public function test_unknown_id_is_refused(): void
    {
        $this->postJson('/api/public/id-photo/lookup', ['student_code' => 'NOPE'])->assertUnprocessable();
    }

    public function test_photo_must_be_an_image(): void
    {
        $this->post('/api/public/id-photo/upload', [
            'student_code' => 'ST0001',
            'photo' => UploadedFile::fake()->create('x.pdf', 10, 'application/pdf'),
        ], ['Accept' => 'application/json'])->assertUnprocessable();
    }

    public function test_list_filters_by_ticked_ids_and_campus(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $other = $this->student->replicate()->fill(['student_code' => 'ST0002', 'name_en' => 'Chan Sreyneang']);
        $other->campus_id = Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork'])->id;
        $other->save();

        $this->actingAs($admin)->getJson('/api/id-cards?ids[]='.$other->id)
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.student_code', 'ST0002');
        $this->actingAs($admin)->getJson('/api/id-cards?campus_id='.$this->student->campus_id)
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.student_code', 'ST0001');
    }

    public function test_excel_export_lists_the_cards(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();

        $response = $this->actingAs($admin)->get('/api/id-cards/export?search=ST0001')->assertOk();
        $this->assertStringContainsString('id-cards-', $response->headers->get('content-disposition'));
        $this->assertGreaterThan(0, filesize($response->getFile()->getPathname()));
    }

    public function test_photo_is_served_through_the_api_for_pdf_export(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->get("/api/id-cards/{$this->student->id}/photo")->assertNotFound();

        $this->actingAs($admin)->post("/api/id-cards/{$this->student->id}/photo", ['photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $this->actingAs($admin)->get("/api/id-cards/{$this->student->id}/photo")->assertOk();
    }
}
