<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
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

    /** Puts the student in Year 1 Semester 1 with this semester status (a newer record wins). */
    private function studying(string $status, ?Student $student = null): Student
    {
        $student ??= $this->student;
        $student->forceFill(['current_year_level' => 1, 'current_semester' => 1])->save();
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status]);

        return $student;
    }

    /** Another student in the same major, shift and campus. */
    private function otherStudent(string $code): Student
    {
        return Student::create([
            'student_code' => $code, 'batch_id' => $this->student->batch_id, 'name_kh' => 'ស', 'name_en' => 'Other '.$code,
            'gender' => 'F', 'date_of_birth' => '2005-01-01', 'shift_id' => $this->student->shift_id,
            'major_id' => $this->student->major_id, 'campus_id' => $this->student->campus_id, 'status' => 'new',
        ]);
    }

    private function listCard(string $code): array
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();

        return $this->actingAs($admin)->getJson('/api/id-cards?search='.$code)->assertOk()->json('data.0');
    }

    public function test_dropped_out_or_deferred_student_has_an_invalid_card(): void
    {
        $this->studying('active');
        $card = $this->listCard('ST0001');
        $this->assertTrue($card['card_valid']);
        $this->assertSame('active', $card['term_status']);

        foreach (['dropout', 'deferred', 'campus_move_out', 'graduated'] as $status) {
            $this->studying($status); // newest record of the current semester decides
            $card = $this->listCard('ST0001');
            $this->assertFalse($card['card_valid'], $status);
            $this->assertSame($status, $card['term_status']);

            // The printed QR code then scans as expired, and the portal knows too.
            $token = basename(parse_url($card['qr_value'], PHP_URL_PATH));
            $this->getJson('/api/public/id-card/'.$token)->assertOk()->assertJsonPath('data.status', 'expired');
            $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])
                ->assertOk()->assertJsonPath('data.card_valid', false);
        }
    }

    public function test_active_re_enrolled_unpaid_and_moved_in_students_have_a_valid_card(): void
    {
        foreach (['active', 're_enrolled', 'unpaid', 'campus_move_in'] as $status) {
            $this->studying($status);
            $this->assertTrue($this->listCard('ST0001')['card_valid'], $status);
        }
    }

    public function test_student_without_a_current_semester_has_an_invalid_card(): void
    {
        $card = $this->listCard('ST0001');
        $this->assertFalse($card['card_valid']);
        $this->assertNull($card['term_status']);
    }

    public function test_list_filters_valid_and_invalid_cards(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->studying('active');
        $this->studying('dropout', $this->otherStudent('ST0002'));
        $this->otherStudent('ST0003'); // no current semester

        $codes = fn (string $query) => collect($this->actingAs($admin)->getJson('/api/id-cards?'.$query)->assertOk()->json('data'))
            ->pluck('student_code')->sort()->values()->all();

        $this->assertSame(['ST0001'], $codes('card_valid=1'));
        $this->assertSame(['ST0002', 'ST0003'], $codes('card_valid=0'));
        $this->assertSame(['ST0001', 'ST0002', 'ST0003'], $codes(''));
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
            ['id', 'student_code', 'name_en', 'name_kh', 'major', 'faculty', 'shift', 'campus', 'batch', 'year_level', 'semester', 'photo_url', 'qr_value', 'issue_date', 'design', 'term_status', 'card_valid'],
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
            'student_code' => 'ST0001', 'password' => '123', 'photo' => $this->photo(),
        ], ['Accept' => 'application/json'])->assertOk();

        $path = $this->student->refresh()->photo_path;
        $this->assertNotNull($path);
        Storage::disk('public')->assertExists($path);
    }

    public function test_new_photo_replaces_the_old_file(): void
    {
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $first = $this->student->refresh()->photo_path;

        $this->travel(25)->hours(); // after the wait between portal uploads
        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $second = $this->student->refresh()->photo_path;

        $this->assertNotSame($first, $second);
        Storage::disk('public')->assertMissing($first);
        Storage::disk('public')->assertExists($second);
        $this->assertCount(1, Storage::disk('public')->files('student-photos'));
    }

    public function test_upload_while_another_is_running_keeps_the_old_photo(): void
    {
        // Another upload for this ID holds the lock for longer than this one waits.
        $lock = \Mockery::mock(\Illuminate\Contracts\Cache\Lock::class);
        $lock->shouldReceive('block')->andThrow(new \Illuminate\Contracts\Cache\LockTimeoutException);
        Cache::partialMock()->shouldReceive('lock')->with('student-photo:ST0001', 60)->andReturn($lock);

        $this->post('/api/public/id-photo/upload', [
            'student_code' => 'ST0001', 'password' => '123', 'photo' => $this->photo(),
        ], ['Accept' => 'application/json', 'Accept-Language' => 'km'])
            ->assertStatus(503)
            ->assertJsonPath('message', 'មិនអាចរក្សាទុករូបថតរបស់អ្នកបានទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។');

        $this->assertNull($this->student->refresh()->photo_path);
        $this->assertSame([], Storage::disk('public')->files('student-photos'));
    }

    public function test_many_students_on_one_network_are_not_blocked(): void
    {
        // A campus Wi-Fi: every student comes from the same IP.
        foreach (range(1, 60) as $n) {
            $this->postJson('/api/public/id-photo/login', ['student_code' => 'S'.$n, 'password' => '123'])
                ->assertUnprocessable(); // unknown ID, but not rate limited
        }
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])->assertOk();
    }

    public function test_one_student_id_cannot_hammer_the_portal(): void
    {
        foreach (range(1, 30) as $n) {
            $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => 'guess'.$n]);
        }

        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'], ['Accept-Language' => 'km'])
            ->assertTooManyRequests()
            ->assertJsonPath('errors.student_code.0', 'ការព្យាយាមច្រើនពេក។ សូមរង់ចាំមួយនាទី រួចព្យាយាមម្តងទៀត។');

        // Another student is not affected.
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'NOPE', 'password' => '123'])->assertUnprocessable();
    }

    public function test_login_shows_the_card_fields_for_review(): void
    {
        $card = $this->postJson('/api/public/id-photo/login', ['student_code' => 'st0001', 'password' => '123'])
            ->assertOk()->json('data');

        $this->assertSame('SOK DARA', $card['name_en']); // stored as "Sok Dara", printed in capitals
        $this->assertSame('12', $card['batch']['code']); // batch "G12" prints as its number
        $this->assertSame('សុខ ដារ៉ា', $card['name_kh']);
        $this->assertSame('Computer Science', $card['major']['name_en']);
        $this->assertSame('Science', $card['faculty']['name_en']);
        $this->assertSame('Main', $card['campus']['name_en']);
        $this->assertNotNull($card['shift']);
        $this->assertStringContainsString('/card/', $card['qr_value']);
        $this->assertSame(now()->toDateString(), $card['issue_date']);
        $this->assertArrayNotHasKey('date_of_birth', $card);
    }

    public function test_qr_code_link_shows_the_card_and_cannot_be_guessed(): void
    {
        $url = $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])->json('data.qr_value');
        $token = basename(parse_url($url, PHP_URL_PATH));

        // A card scans as valid only while the student studies this semester.
        $this->getJson('/api/public/id-card/'.$token)->assertOk()->assertJsonPath('data.status', 'expired');
        $this->student->forceFill(['current_year_level' => 1, 'current_semester' => 1])->save();
        $this->student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => 'active']);

        $data = $this->getJson('/api/public/id-card/'.$token)->assertOk()->json('data');
        $this->assertSame('active', $data['status']);
        $card = $data['card'];
        $this->assertSame('ST0001', $card['student_code']);
        $this->assertSame('SOK DARA', $card['name_en']); // stored as "Sok Dara", printed in capitals
        $this->assertArrayNotHasKey('date_of_birth', $card);
        // The photo is shown so the face can be compared; the QR link is not needed on the page.
        $this->assertArrayHasKey('photo_url', $card);
        $this->assertArrayNotHasKey('qr_value', $card);

        // Right id with a forged signature, or a bare id, finds nothing.
        $this->getJson('/api/public/id-card/'.$this->student->id.'-0000000000000000')->assertNotFound();
        $this->getJson('/api/public/id-card/'.$this->student->id)->assertNotFound();
    }

    public function test_unknown_id_is_refused(): void
    {
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'NOPE', 'password' => '123'])->assertUnprocessable();
    }

    public function test_wrong_or_missing_password_is_refused(): void
    {
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => 'wrong'])
            ->assertUnprocessable()->assertJsonPath('errors.student_code.0', 'Student ID or password is incorrect.');
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001'])->assertUnprocessable();
        $this->post('/api/public/id-photo/upload', ['student_code' => 'ST0001', 'password' => 'wrong', 'photo' => $this->photo()], ['Accept' => 'application/json'])
            ->assertUnprocessable();
        $this->assertNull($this->student->refresh()->photo_path);
    }

    public function test_password_comes_from_config(): void
    {
        config(['students.portal_password' => 'secret']);
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])->assertUnprocessable();
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => 'secret'])->assertOk();
    }

    public function test_photo_over_2mb_is_refused(): void
    {
        $this->post('/api/public/id-photo/upload', [
            'student_code' => 'ST0001', 'password' => '123',
            'photo' => UploadedFile::fake()->image('big.jpg', 400, 500)->size(2049),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('photo');
    }

    public function test_student_downloads_own_photo_for_the_card_image(): void
    {
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        $this->postJson('/api/public/id-photo/photo', $credentials)->assertNotFound();

        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $this->assertStringStartsWith('data:image/jpeg;base64,', $this->postJson('/api/public/id-photo/photo', $credentials)->assertOk()->json('data'));
        $this->postJson('/api/public/id-photo/photo', [...$credentials, 'password' => 'wrong'])->assertUnprocessable();
    }

    public function test_photo_must_be_an_image(): void
    {
        $this->post('/api/public/id-photo/upload', [
            'student_code' => 'ST0001', 'password' => '123',
            'photo' => UploadedFile::fake()->create('x.pdf', 10, 'application/pdf'),
        ], ['Accept' => 'application/json'])->assertUnprocessable();
    }

    public function test_photo_with_huge_dimensions_is_refused(): void
    {
        // A small file can still be a giant picture that crashes the browser when the card is drawn.
        $this->post('/api/public/id-photo/upload', [
            'student_code' => 'ST0001', 'password' => '123',
            'photo' => UploadedFile::fake()->image('wide.png', 5001, 300),
        ], ['Accept' => 'application/json', 'Accept-Language' => 'km'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.photo.0', 'រូបថតត្រូវមានទទឹង និងកម្ពស់ចន្លោះពី 200 ដល់ 5000 ភីកសែល។ សូមជ្រើសរើសរូបថតផ្សេង។');

        $this->assertNull($this->student->refresh()->photo_path);
    }

    public function test_student_code_sent_as_a_list_is_refused_not_a_server_error(): void
    {
        $this->post('/api/public/id-photo/upload', [
            'student_code' => ['ST0001'], 'password' => '123', 'photo' => $this->photo(),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('student_code');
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
        $this->assertSame(['Khmer OS Siemreap'], $this->fontsInXlsx($response->getFile()->getPathname()));
    }

    public function test_photo_is_served_through_the_api_for_pdf_export(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->get("/api/id-cards/{$this->student->id}/photo")->assertNotFound();

        $this->actingAs($admin)->post("/api/id-cards/{$this->student->id}/photo", ['photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $this->actingAs($admin)->get("/api/id-cards/{$this->student->id}/photo")->assertOk();
    }

    public function test_admin_closes_student_uploads_and_the_portal_refuses_photos(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];

        // Open by default, so the portal keeps working until someone closes it.
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.uploads_open', true);

        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => false])
            ->assertOk()->assertJsonPath('data.student_uploads_open', false);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'IdCardSettings', 'event' => 'updated']);

        // Students can still sign in and see their card, but not upload.
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.uploads_open', false);
        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertForbidden();
        $this->assertNull($this->student->refresh()->photo_path);

        // Staff still upload on the ID cards screen.
        $this->actingAs($admin)->post("/api/id-cards/{$this->student->id}/photo", ['photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();

        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => true])->assertOk();
        $this->travel(25)->hours(); // the staff upload started the student's wait
        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
    }

    public function test_staff_without_permission_cannot_change_the_upload_switch(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->putJson('/api/id-cards/settings', ['student_uploads_open' => false])->assertForbidden();
        $this->assertTrue(\App\Services\IdCards\PhotoUploadWindow::isOpen());
    }

    public function test_list_and_export_filter_by_photo_submission_date(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->student->forceFill(['photo_path' => 'a.jpg', 'photo_uploaded_at' => '2026-12-05 03:00:00'])->save();
        $this->otherStudent('ST0002')->forceFill(['photo_path' => 'b.jpg', 'photo_uploaded_at' => '2026-12-15 03:00:00'])->save();
        $this->otherStudent('ST0003'); // no photo: never in a date range

        $this->actingAs($admin)->getJson('/api/id-cards?uploaded_from=2026-12-01T00:00:00Z&uploaded_to=2026-12-10T00:00:00Z')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.student_code', 'ST0001');
        $this->actingAs($admin)->getJson('/api/id-cards?uploaded_from=2026-12-10T00:00:00Z')
            ->assertOk()->assertJsonCount(1, 'data')->assertJsonPath('data.0.student_code', 'ST0002');
        $this->actingAs($admin)->getJson('/api/id-cards?uploaded_to=2026-12-20T00:00:00Z')
            ->assertOk()->assertJsonCount(2, 'data');
        // A time zone offset is respected: 10:00 in Phnom Penh is 03:00 UTC.
        $this->actingAs($admin)->getJson('/api/id-cards?uploaded_from='.urlencode('2026-12-05T10:00:00+07:00').'&uploaded_to='.urlencode('2026-12-05T10:00:01+07:00'))
            ->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs($admin)->get('/api/id-cards/export?uploaded_from=2026-12-10T00:00:00Z')->assertOk();
        $this->actingAs($admin)->getJson('/api/id-cards?uploaded_from=not-a-date')->assertUnprocessable();
    }

    public function test_card_design_follows_the_degree_type(): void
    {
        $degree = fn (string $code) => DegreeType::firstOrCreate(['code' => $code], ['name_en' => $code])->id;

        $this->assertSame('bachelor', $this->listCard('ST0001')['design']); // no degree type

        $this->student->forceFill(['degree_type_id' => $degree('BACH')])->save();
        $this->assertSame('bachelor', $this->listCard('ST0001')['design']);

        $this->student->forceFill(['degree_type_id' => $degree('MAST')])->save();
        $this->assertSame('master', $this->listCard('ST0001')['design']);

        $this->student->forceFill(['degree_type_id' => $degree('PHD')])->save();
        $this->assertSame('phd', $this->listCard('ST0001')['design']);
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])
            ->assertOk()->assertJsonPath('data.design', 'phd');
    }

    public function test_student_uploads_only_inside_the_collection_dates(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        $upload = fn () => $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json']);

        // Not open yet: the switch is on, but the period starts tomorrow.
        $this->actingAs($admin)->putJson('/api/id-cards/settings', [
            'student_uploads_open' => true, 'opens_at' => now()->addDay()->toIso8601String(), 'closes_at' => now()->addDays(5)->toIso8601String(),
        ])->assertOk()->assertJsonPath('data.student_uploads_open', true)->assertJsonPath('data.accepting_now', false);
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()
            ->assertJsonPath('data.uploads_open', false)
            ->assertJsonPath('data.uploads_opens_at', now()->addDay()->utc()->toIso8601String());
        $upload()->assertForbidden();
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'IdCardSettings', 'event' => 'updated']);

        // Inside the period.
        $this->travel(2)->days();
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.uploads_open', true);
        $upload()->assertOk();

        // Saving the switch alone keeps the dates.
        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => true])
            ->assertOk()->assertJsonPath('data.closes_at', now()->addDays(3)->utc()->toIso8601String());

        // Period over.
        $this->travel(4)->days();
        $this->assertFalse(\App\Services\IdCards\PhotoUploadWindow::isOpen());
        $upload()->assertForbidden();

        // Clearing the dates leaves only the switch.
        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => true, 'opens_at' => null, 'closes_at' => null])
            ->assertOk()->assertJsonPath('data.accepting_now', true)->assertJsonPath('data.closes_at', null);
    }

    public function test_closing_date_must_be_after_the_opening_date(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->putJson('/api/id-cards/settings', [
            'student_uploads_open' => true, 'opens_at' => '2027-01-10T00:00:00Z', 'closes_at' => '2027-01-05T00:00:00Z',
        ])->assertUnprocessable()->assertJsonValidationErrors('closes_at');
        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => true, 'opens_at' => 'soon'])
            ->assertUnprocessable()->assertJsonValidationErrors('opens_at');
    }

    public function test_student_waits_24_hours_before_changing_the_photo(): void
    {
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        $upload = fn () => $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json', 'Accept-Language' => 'km']);

        // The first photo is never held back.
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.next_upload_at', null);
        $upload()->assertOk()->assertJsonPath('data.next_upload_at', now()->addHours(24)->utc()->toIso8601String());
        $first = $this->student->refresh()->photo_path;

        // A second one within 24 hours is refused, in the student's language, and the photo is kept.
        $this->travel(23)->hours();
        $upload()->assertTooManyRequests()->assertHeader('Retry-After', 3600)
            ->assertJsonPath('message', 'អ្នកបានបញ្ចូលរូបថតរួចហើយ។ អ្នកអាចប្តូររូបថតបាន 24 ម៉ោង បន្ទាប់ពីការបញ្ចូលចុងក្រោយ។');
        $this->assertSame($first, $this->student->refresh()->photo_path);

        $this->travel(1)->hours();
        $upload()->assertOk();
        $this->assertNotSame($first, $this->student->refresh()->photo_path);
    }

    public function test_staff_removing_the_photo_lets_the_student_upload_again_at_once(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        $upload = fn () => $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json']);

        $upload()->assertOk();
        $upload()->assertTooManyRequests();

        $this->actingAs($admin)->deleteJson("/api/id-cards/{$this->student->id}/photo")->assertOk();
        $upload()->assertOk();
    }
}
