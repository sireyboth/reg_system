<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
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

        $portal = $this->signIn(); // one session; re-opening the page does not count as another sign-in
        foreach (['dropout', 'deferred', 'campus_move_out', 'graduated'] as $status) {
            $this->studying($status); // newest record of the current semester decides
            $card = $this->listCard('ST0001');
            $this->assertFalse($card['card_valid'], $status);
            $this->assertSame($status, $card['term_status']);

            // The printed QR code then scans as expired, and the portal knows too.
            $token = basename(parse_url($card['qr_value'], PHP_URL_PATH));
            $this->getJson('/api/public/id-card/'.$token)->assertOk()->assertJsonPath('data.status', 'expired');
            $this->postJson('/api/public/id-photo/login', $portal)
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

    public function test_stats_count_photos_valid_expired_blocked_and_downloaded_cards(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->studying('active');
        $this->student->forceFill(['photo_path' => 'a.jpg', 'photo_uploaded_at' => now(), 'card_downloaded_at' => now()])->save();
        $dropped = $this->studying('dropout', $this->otherStudent('ST0002'));
        $dropped->forceFill(['photo_path' => 'b.jpg', 'photo_uploaded_at' => now(), 'portal_sign_ins' => 3, 'portal_last_sign_in_at' => now()])->save();
        $this->otherStudent('ST0003'); // no current semester, no photo
        $this->otherStudent('ST0004')->delete(); // soft-deleted rows are not counted

        $this->actingAs($admin)->getJson('/api/id-cards/stats')->assertOk()->assertExactJson(['data' => [
            'programs' => ['bachelor' => 3, 'master' => 0, 'phd' => 0], 'total' => 3, 'uploaded' => 2, 'not_uploaded' => 1, 'valid' => 1, 'expired' => 2,
            'sign_in_blocked' => 1, 'card_downloaded' => 1, 'printed' => 0, 'exported' => 0,
        ]]);

        // A click on a total lists exactly the students it counted.
        $codes = fn (string $filter) => array_column($this->getJson('/api/id-cards?'.$filter)->assertOk()->json('data'), 'student_code');
        $this->assertSame(['ST0001'], $codes('card_downloaded=1'));
        $this->assertSame(['ST0002', 'ST0003'], $codes('card_downloaded=0'));
        $this->assertSame(['ST0002'], $codes('sign_in_blocked=1'));
        $this->assertSame(['ST0001', 'ST0003'], $codes('sign_in_blocked=0'));

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->getJson('/api/id-cards/stats')->assertForbidden();
    }

    public function test_printed_and_exported_cards_are_marked_until_allowed_again(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $other = $this->otherStudent('ST0002');
        $third = $this->otherStudent('ST0003');
        $updatedAt = $this->student->fresh()->updated_at;
        $codes = fn (string $output) => array_column($this->getJson('/api/id-cards?output='.$output)->assertOk()->json('data'), 'student_code');

        $this->travel(5)->minutes();
        $this->actingAs($admin)->postJson('/api/id-cards/output', ['action' => 'printed', 'ids' => [$this->student->id]])
            ->assertOk()->assertJsonPath('data.count', 1);
        $this->postJson('/api/id-cards/output', ['action' => 'exported', 'ids' => [$other->id]])->assertOk();

        $this->assertNotNull($this->listCard('ST0001')['printed_at']);
        $this->assertNull($this->listCard('ST0001')['exported_at']);
        $this->assertSame(['ST0001'], $codes('printed'));
        $this->assertSame(['ST0002'], $codes('exported'));
        $this->assertSame(['ST0003'], $codes('none'));
        $this->getJson('/api/id-cards/stats')->assertJsonPath('data.printed', 1)->assertJsonPath('data.exported', 1);
        $this->assertEquals($updatedAt, $this->student->fresh()->updated_at); // the student's own record did not change

        // Only the two locked cards change; the third was never printed.
        $this->postJson('/api/id-cards/output/allow-again', ['ids' => [$this->student->id, $other->id, $third->id]])
            ->assertOk()->assertJsonPath('data.count', 2);
        $this->assertCount(3, $codes('none'));

        $log = ActivityLog::where('record_type', 'StudentCardOutput')->where('subject_id', $this->student->id)->orderBy('id')->get();
        $this->assertCount(2, $log);
        $this->assertSame($admin->id, $log[1]->causer_id);
        $this->assertNotNull($log[1]->properties['old']['card_printed_at']);
        $this->assertNull($log[1]->properties['new']['card_printed_at']);
    }

    public function test_new_photo_lets_the_card_be_printed_again(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->student->forceFill(['card_printed_at' => now(), 'card_exported_at' => now()])->save();

        $this->actingAs($admin)->postJson("/api/id-cards/{$this->student->id}/photo", ['photo' => $this->photo()])
            ->assertOk()->assertJsonPath('data.printed_at', null)->assertJsonPath('data.exported_at', null);
    }

    public function test_marking_and_allowing_cards_needs_permission_and_valid_input(): void
    {
        $ids = ['ids' => [$this->student->id]];
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->postJson('/api/id-cards/output', ['action' => 'printed', ...$ids])->assertForbidden();
        $this->postJson('/api/id-cards/output/allow-again', $ids)->assertForbidden();

        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->postJson('/api/id-cards/output', ['action' => 'burned', ...$ids])->assertUnprocessable();
        $this->postJson('/api/id-cards/output', ['action' => 'printed', 'ids' => range(1, 501)])->assertUnprocessable();
    }

    public function test_public_pages_do_not_show_when_the_card_was_printed(): void
    {
        $this->student->forceFill(['card_printed_at' => now()])->save();
        $credentials = $this->signIn();
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()
            ->assertJsonMissingPath('data.printed_at')->assertJsonMissingPath('data.exported_at');

        $token = basename(parse_url($this->listCard('ST0001')['qr_value'], PHP_URL_PATH));
        $this->getJson('/api/public/id-card/'.$token)->assertOk()->assertJsonPath('data.status', 'active')
            ->assertJsonMissingPath('data.card.printed_at')->assertJsonMissingPath('data.card.exported_at');
    }

    /**
     * Signs in to the ID card portal; returns what later portal requests send (ID, password, session key).
     * A student without a current semester is first put in an Active one: only studying students upload.
     */
    private function signIn(string $code = 'ST0001'): array
    {
        $student = Student::where('student_code', $code)->latest('id')->firstOrFail();
        if (! $student->current_year_level) {
            $this->studying('active', $student);
        }
        $credentials = ['student_code' => $code, 'password' => '123'];
        $session = $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->json('session');

        return [...$credentials, 'session' => $session];
    }

    private function photo(): UploadedFile
    {
        return UploadedFile::fake()->image('me.jpg', 600, 800);
    }

    public function test_card_contains_only_the_printed_fields(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();

        $card = $this->actingAs($admin)->getJson('/api/id-cards?search=ST0001')
            ->assertOk()->json('data.0');

        $this->assertSame(
            ['id', 'student_code', 'name_en', 'name_kh', 'major', 'faculty', 'shift', 'campus', 'batch', 'year_level', 'semester', 'photo_url', 'qr_value', 'issue_date', 'design', 'portal_sign_ins', 'upload_pass_until', 'printed_at', 'exported_at', 'term_status', 'card_valid'],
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
            ...$this->signIn(), 'photo' => $this->photo(),
        ], ['Accept' => 'application/json'])->assertOk();

        $path = $this->student->refresh()->photo_path;
        $this->assertNotNull($path);
        Storage::disk('public')->assertExists($path);
    }

    public function test_new_photo_replaces_the_old_file(): void
    {
        $credentials = $this->signIn();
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
            ...$this->signIn(), 'photo' => $this->photo(),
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
            ...$this->signIn(),
            'photo' => UploadedFile::fake()->image('big.jpg', 600, 800)->size(2049),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('photo');
    }

    public function test_student_downloads_own_photo_for_the_card_image(): void
    {
        $credentials = $this->signIn();
        $this->postJson('/api/public/id-photo/photo', $credentials)->assertNotFound();

        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $this->assertStringStartsWith('data:image/jpeg;base64,', $this->postJson('/api/public/id-photo/photo', $credentials)->assertOk()->json('data'));
        $this->postJson('/api/public/id-photo/photo', [...$credentials, 'password' => 'wrong'])->assertUnprocessable();
    }

    public function test_photo_whose_file_is_missing_can_be_uploaded_again_without_the_wait(): void
    {
        $credentials = $this->signIn();
        $upload = fn () => $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json']);
        $upload()->assertOk();
        $upload()->assertStatus(429);

        Storage::disk('public')->delete($this->student->refresh()->photo_path);
        $this->postJson('/api/public/id-photo/photo', $credentials)->assertNotFound();
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.next_upload_at', null);
        $upload()->assertOk();
    }

    public function test_staff_upload_says_what_is_wrong_with_the_photo(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->actingAs($admin)->post("/api/id-cards/{$this->student->id}/photo", [
            'photo' => UploadedFile::fake()->image('small.jpg', 599, 800),
        ], ['Accept' => 'application/json'])->assertUnprocessable()
            ->assertJsonPath('errors.photo.0', 'Photo quality is too low or too large. It must be at least 600 x 800 pixels and at most 5000 pixels a side.');
    }

    public function test_photo_must_be_an_image(): void
    {
        $this->post('/api/public/id-photo/upload', [
            ...$this->signIn(),
            'photo' => UploadedFile::fake()->create('x.pdf', 10, 'application/pdf'),
        ], ['Accept' => 'application/json'])->assertUnprocessable();
    }

    public function test_low_quality_photo_is_refused(): void
    {
        $this->post('/api/public/id-photo/upload', [
            ...$this->signIn(),
            'photo' => UploadedFile::fake()->image('small.jpg', 599, 800),
        ], ['Accept' => 'application/json'])->assertUnprocessable()->assertJsonValidationErrors('photo');
    }

    public function test_photo_with_huge_dimensions_is_refused(): void
    {
        // A small file can still be a giant picture that crashes the browser when the card is drawn.
        $this->post('/api/public/id-photo/upload', [
            ...$this->signIn(),
            'photo' => UploadedFile::fake()->image('wide.png', 5001, 900),
        ], ['Accept' => 'application/json', 'Accept-Language' => 'km'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.photo.0', 'រូបថតត្រូវមានយ៉ាងតិច 600 x 800 ភីកសែល ហើយមិនលើសពី 5000 ភីកសែល។ សូមជ្រើសរើសរូបថតផ្សេង។');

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
        $credentials = $this->signIn();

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

    public function test_list_and_totals_by_program_group_other_degrees_as_bachelor(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $degree = fn (string $code) => DegreeType::firstOrCreate(['code' => $code], ['name_en' => $code])->id;
        // ST0001 has no degree type.
        foreach (['ST0002' => 'ASSOC', 'ST0003' => 'BACH', 'ST0004' => 'MAST', 'ST0005' => 'PHD'] as $code => $type) {
            $this->otherStudent($code)->forceFill(['degree_type_id' => $degree($type)])->save();
        }
        $this->actingAs($admin);
        $codes = fn (string $program) => array_column($this->getJson('/api/id-cards?program='.$program)->assertOk()->json('data'), 'student_code');

        $this->assertSame(['ST0001', 'ST0002', 'ST0003'], $codes('bachelor'));
        $this->assertSame(['ST0004'], $codes('master'));
        $this->assertSame(['ST0005'], $codes('phd'));
        $this->getJson('/api/id-cards?program=diploma')->assertUnprocessable();

        $this->getJson('/api/id-cards/stats?program=master')->assertOk()->assertJsonPath('data.total', 1)
            ->assertJsonPath('data.programs', ['bachelor' => 3, 'master' => 1, 'phd' => 1]);
        $this->get('/api/id-cards/export?program=phd')->assertOk();
    }

    public function test_student_uploads_only_inside_the_collection_dates(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = $this->signIn();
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
        $credentials = $this->signIn();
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
        $credentials = $this->signIn();
        $upload = fn () => $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json']);

        $upload()->assertOk();
        $upload()->assertTooManyRequests();

        $this->actingAs($admin)->deleteJson("/api/id-cards/{$this->student->id}/photo")->assertOk();
        $upload()->assertOk();
    }

    public function test_student_downloads_the_card_once_per_photo(): void
    {
        $credentials = $this->signIn();
        $headers = ['Accept' => 'application/json', 'Accept-Language' => 'km'];

        // No photo yet: nothing to download.
        $this->postJson('/api/public/id-photo/downloaded', $credentials)->assertUnprocessable();

        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], $headers)
            ->assertOk()->assertJsonPath('data.card_downloaded', false);
        $this->postJson('/api/public/id-photo/photo', $credentials)->assertOk();

        // First download counts; the photo data for building the card image is then refused.
        $this->postJson('/api/public/id-photo/downloaded', $credentials)->assertOk()->assertJsonPath('data.card_downloaded', true);
        $this->assertNotNull($this->student->refresh()->card_downloaded_at);
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.card_downloaded', true);
        $this->postJson('/api/public/id-photo/photo', $credentials, $headers)->assertForbidden()
            ->assertJsonPath('message', 'អ្នកបានទាញយកកាតរបស់អ្នករួចហើយ។ សូមបញ្ចូលរូបថតថ្មី ដើម្បីទាញយកម្តងទៀត។');
        $this->postJson('/api/public/id-photo/downloaded', $credentials)->assertStatus(409);

        // A new photo (after the 24-hour wait) gives a new card to download.
        $this->travel(25)->hours();
        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], $headers)
            ->assertOk()->assertJsonPath('data.card_downloaded', false);
        $this->postJson('/api/public/id-photo/photo', $credentials)->assertOk();
        $this->postJson('/api/public/id-photo/downloaded', $credentials)->assertOk();
    }

    public function test_staff_photo_lets_the_student_download_again(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = $this->signIn();
        $this->student->forceFill(['photo_path' => 'old.jpg', 'photo_uploaded_at' => now()->subDays(3), 'card_downloaded_at' => now()->subDay()])->save();

        $this->postJson('/api/public/id-photo/photo', $credentials)->assertForbidden();

        $this->actingAs($admin)->post("/api/id-cards/{$this->student->id}/photo", ['photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
        $this->assertNull($this->student->refresh()->card_downloaded_at);
        $this->postJson('/api/public/id-photo/photo', $credentials)->assertOk();
    }

    public function test_admin_gives_one_student_a_special_upload_pass(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = $this->signIn();
        $upload = fn () => $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json']);
        $other = $this->otherStudent('ST0002');

        // Uploads closed, and the student is also inside their 24-hour wait.
        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => false])->assertOk();
        $this->student->forceFill(['photo_path' => 'old.jpg', 'photo_uploaded_at' => now()->subHour()])->save();
        $upload()->assertForbidden();

        $until = now()->addDays(3)->startOfMinute();
        $this->actingAs($admin)->putJson("/api/id-cards/{$this->student->id}/upload-pass", ['until' => $until->toIso8601String()])
            ->assertOk()->assertJsonPath('data.upload_pass_until', $until->utc()->toIso8601String());
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentUploadPass', 'event' => 'created']);

        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()
            ->assertJsonPath('data.uploads_open', true)->assertJsonPath('data.special_upload', true)
            ->assertJsonPath('data.next_upload_at', null)->assertJsonMissingPath('data.upload_pass_until');
        // Only this student: the other one is still closed.
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0002', 'password' => '123'])->assertOk()->assertJsonPath('data.uploads_open', false);

        // One photo uses the pass up.
        $upload()->assertOk()->assertJsonPath('data.special_upload', false)->assertJsonPath('data.uploads_open', false);
        $this->assertNull($this->student->refresh()->photo_upload_pass_until);
        $upload()->assertForbidden();
        $this->assertNull($other->refresh()->photo_upload_pass_until);
    }

    public function test_upload_pass_expires_and_can_be_cancelled(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $credentials = $this->signIn();
        $this->actingAs($admin)->putJson('/api/id-cards/settings', ['student_uploads_open' => false])->assertOk();

        $this->actingAs($admin)->putJson("/api/id-cards/{$this->student->id}/upload-pass", ['until' => now()->addDay()->toIso8601String()])->assertOk();
        $this->travel(2)->days();
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.special_upload', false);
        $this->assertNull($this->listCard('ST0001')['upload_pass_until']);

        $this->actingAs($admin)->putJson("/api/id-cards/{$this->student->id}/upload-pass", ['until' => now()->addDay()->toIso8601String()])->assertOk();
        $this->actingAs($admin)->putJson("/api/id-cards/{$this->student->id}/upload-pass", ['until' => null])
            ->assertOk()->assertJsonPath('data.upload_pass_until', null);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentUploadPass', 'event' => 'deleted']);
        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonPath('data.uploads_open', false);
    }

    public function test_upload_pass_needs_permission_and_a_valid_time(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $url = "/api/id-cards/{$this->student->id}/upload-pass";

        $this->actingAs($staff)->putJson($url, ['until' => now()->addDay()->toIso8601String()])->assertForbidden();
        $this->actingAs($admin)->putJson($url, ['until' => now()->subHour()->toIso8601String()])->assertUnprocessable()->assertJsonValidationErrors('until');
        $this->actingAs($admin)->putJson($url, ['until' => now()->addDays(120)->toIso8601String()])->assertUnprocessable()->assertJsonValidationErrors('until');
        $this->actingAs($admin)->putJson($url, [])->assertUnprocessable()->assertJsonValidationErrors('until');
        $this->assertNull($this->student->refresh()->photo_upload_pass_until);
    }

    public function test_scan_page_does_not_show_the_upload_pass(): void
    {
        $this->studying('active');
        $this->student->forceFill(['photo_upload_pass_until' => now()->addDay()])->save();
        $token = \App\Services\IdCards\CardLinks::token($this->student);
        $this->getJson("/api/public/id-card/{$token}")->assertOk()->assertJsonMissingPath('data.card.upload_pass_until')->assertJsonMissingPath('data.card.portal_sign_ins');
    }

    public function test_one_student_id_signs_in_at_most_three_times(): void
    {
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        foreach (range(1, 3) as $n) {
            $this->postJson('/api/public/id-photo/login', $credentials)->assertOk()->assertJsonMissingPath('data.portal_sign_ins');
        }

        // The 4th sign-in gets the warning, in the student's language, with the (Cambodian) time it opens again.
        $again = $this->student->refresh()->portal_last_sign_in_at->addHours(12)->timezone('Asia/Phnom_Penh')->format('j M Y, H:i');
        $this->postJson('/api/public/id-photo/login', $credentials, ['Accept-Language' => 'km'])
            ->assertUnprocessable()
            ->assertJsonPath('errors.student_code.0', 'អត្តលេខនិស្សិតនេះបានចូលប្រើ 3 ដងរួចហើយ។ អ្នកអាចចូលម្តងទៀតបន្ទាប់ពី '.$again.'។ បើត្រូវការមុននេះ សូមទាក់ទងការិយាល័យសិក្សា។');
        $this->assertSame(3, $this->student->refresh()->portal_sign_ins);

        // A wrong password never counts, and still says only "incorrect".
        $this->postJson('/api/public/id-photo/login', [...$credentials, 'password' => 'nope'])->assertUnprocessable()
            ->assertJsonPath('errors.student_code.0', 'Student ID or password is incorrect.');

        // Other students are not affected.
        $this->otherStudent('ST0002');
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0002', 'password' => '123'])->assertOk();
    }

    public function test_sign_ins_start_again_twelve_hours_after_the_last_one(): void
    {
        $this->travelTo('2026-12-30 01:00:00');
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        $login = fn () => $this->postJson('/api/public/id-photo/login', $credentials);
        $blocked = fn () => $this->actingAs(User::where('email', 'admin@example.com')->firstOrFail())
            ->getJson('/api/id-cards/stats')->assertOk()->json('data.sign_in_blocked');
        $login()->assertOk();
        $this->travelTo('2026-12-30 05:00:00');
        $login()->assertOk();
        $login()->assertOk();

        // 12 hours count from the last sign-in (05:00), and a refused try does not make the wait longer.
        $this->travelTo('2026-12-30 16:59:00');
        $login()->assertUnprocessable();
        $this->assertSame(1, $blocked());

        $this->travelTo('2026-12-30 17:00:00');
        $this->assertSame(0, $blocked());
        $this->assertSame(['ST0001'], array_column($this->getJson('/api/id-cards?sign_in_blocked=0')->json('data'), 'student_code'));
        $login()->assertOk();
        $this->assertSame(1, $this->student->refresh()->portal_sign_ins);
    }

    public function test_sign_ins_from_before_the_time_was_kept_do_not_block(): void
    {
        $this->student->forceFill(['portal_sign_ins' => 3, 'portal_last_sign_in_at' => null])->save();
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])->assertOk();
    }

    public function test_refreshing_the_page_does_not_count_as_a_sign_in(): void
    {
        $portal = $this->signIn();
        foreach (range(1, 5) as $n) {
            $this->postJson('/api/public/id-photo/login', $portal)->assertOk()->assertJsonPath('session', $portal['session']);
        }
        $this->assertSame(1, $this->student->refresh()->portal_sign_ins);
        $this->assertArrayNotHasKey('portal_session_hash', $this->student->toArray());
    }

    public function test_portal_requests_need_the_current_session(): void
    {
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        // ID and password alone, without signing in, cannot skip the limit.
        $this->post('/api/public/id-photo/upload', [...$credentials, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertUnauthorized();
        $this->postJson('/api/public/id-photo/photo', [...$credentials, 'session' => 'guess'])->assertUnauthorized();

        // Signing in again (another phone) ends the first session.
        $first = $this->signIn();
        $second = $this->signIn();
        $this->post('/api/public/id-photo/upload', [...$first, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertUnauthorized();
        $this->post('/api/public/id-photo/upload', [...$second, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
    }

    public function test_admin_allows_a_blocked_student_to_sign_in_again(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $credentials = ['student_code' => 'ST0001', 'password' => '123'];
        foreach (range(1, 3) as $n) {
            $this->signIn();
        }
        $this->postJson('/api/public/id-photo/login', $credentials)->assertUnprocessable();
        $card = $this->listCard('ST0001')['portal_sign_ins'];
        $this->assertSame([3, 3], [$card['used'], $card['limit']]);
        $this->assertNotNull($card['resets_at']);

        $this->actingAs($staff)->postJson("/api/id-cards/{$this->student->id}/portal-sign-ins/reset")->assertForbidden();
        $this->actingAs($admin)->postJson("/api/id-cards/{$this->student->id}/portal-sign-ins/reset")
            ->assertOk()->assertJsonPath('data.portal_sign_ins.used', 0);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentPortalSignIn', 'event' => 'updated']);

        $this->postJson('/api/public/id-photo/login', $credentials)->assertOk();
    }

    public function test_admin_allows_many_blocked_students_to_sign_in_again(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->student->forceFill(['portal_sign_ins' => 3, 'portal_last_sign_in_at' => now()])->save();
        $blocked = $this->otherStudent('ST0002');
        $blocked->forceFill(['portal_sign_ins' => 3, 'portal_last_sign_in_at' => now()])->save();
        $open = $this->otherStudent('ST0003');
        $open->forceFill(['portal_sign_ins' => 1, 'portal_last_sign_in_at' => now()])->save();
        $unticked = $this->otherStudent('ST0004');
        $unticked->forceFill(['portal_sign_ins' => 3, 'portal_last_sign_in_at' => now()])->save();
        $ids = ['ids' => [$this->student->id, $blocked->id, $open->id]];

        $this->actingAs($staff)->postJson('/api/id-cards/portal-sign-ins/reset', $ids)->assertForbidden();
        $this->actingAs($admin)->postJson('/api/id-cards/portal-sign-ins/reset', $ids)->assertOk()->assertJsonPath('data.count', 2);

        $this->assertSame([0, 0, 1, 3], array_map(fn ($s) => (int) $s->fresh()->portal_sign_ins, [$this->student, $blocked, $open, $unticked]));
        $this->assertSame(2, ActivityLog::where('record_type', 'StudentPortalSignIn')->count());
    }

    public function test_sign_in_limit_comes_from_config(): void
    {
        config(['students.portal_sign_in_limit' => 1]);
        $this->signIn();
        $this->postJson('/api/public/id-photo/login', ['student_code' => 'ST0001', 'password' => '123'])->assertUnprocessable();
    }

    public function test_only_studying_students_upload_their_photo(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        // One sign-in; each status below is checked by re-opening the page (same session).
        $portal = ['student_code' => 'ST0001', 'password' => '123', 'session' => null];

        foreach (['retake_subject', 'add_subject', 'other', 'dropout'] as $status) {
            $this->studying($status);
            $portal['session'] = $this->postJson('/api/public/id-photo/login', $portal)
                ->assertOk()
                ->assertJsonPath('data.card_valid', false)
                ->assertJsonPath('data.can_upload_photo', false)
                ->assertJsonPath('data.uploads_open', false)
                ->json('session');

            $this->post('/api/public/id-photo/upload', [...$portal, 'photo' => $this->photo()], ['Accept' => 'application/json', 'Accept-Language' => 'km'])
                ->assertForbidden()
                ->assertJsonPath('message', 'មានតែនិស្សិតដែលកំពុងសិក្សាក្នុងឆមាសនេះប៉ុណ្ណោះ ដែលអាចបញ្ចូលរូបថតបាន។ សូមទាក់ទងការិយាល័យសិក្សា។');
        }

        // Not even with a special upload pass from an admin.
        $this->actingAs($admin)->putJson("/api/id-cards/{$this->student->id}/upload-pass", ['until' => now()->addDay()->toIso8601String()])->assertOk();
        $this->postJson('/api/public/id-photo/login', $portal)->assertOk()->assertJsonPath('data.special_upload', false);
        $this->post('/api/public/id-photo/upload', [...$portal, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertForbidden();
        $this->assertNull($this->student->refresh()->photo_path);

        // Staff can still upload for them.
        $this->actingAs($admin)->post("/api/id-cards/{$this->student->id}/photo", ['photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();

        // Back to Active: the student uploads again.
        $this->studying('active');
        $this->postJson('/api/public/id-photo/login', $portal)->assertOk()->assertJsonPath('data.can_upload_photo', true);
    }

    public function test_portal_opens_the_registration_in_which_the_student_is_active(): void
    {
        // Active in batch G12 (older registration); a newer registration of the same ID in another
        // batch only retakes a subject.
        $this->studying('active');
        $retake = Student::create([
            'student_code' => 'ST0001', 'batch_id' => Batch::create(['code' => 'G14', 'name_en' => 'G14'])->id,
            'name_kh' => 'សុខ ដារ៉ា', 'name_en' => 'Sok Dara', 'gender' => 'M', 'date_of_birth' => '2005-04-12',
            'shift_id' => $this->student->shift_id, 'major_id' => $this->student->major_id, 'campus_id' => $this->student->campus_id, 'status' => 'old',
        ]);
        $this->studying('retake_subject', $retake);

        $portal = $this->signIn();
        $this->postJson('/api/public/id-photo/login', $portal)->assertOk()
            ->assertJsonPath('data.id', $this->student->id)
            ->assertJsonPath('data.batch.code', '12')
            ->assertJsonPath('data.can_upload_photo', true);
        $this->post('/api/public/id-photo/upload', [...$portal, 'photo' => $this->photo()], ['Accept' => 'application/json'])->assertOk();
    }
}
