<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\StudentPortalAccount;
use App\Models\StudentRequest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class DigitalDocsTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private const DEFAULT_PASSWORD = '123';

    private Student $student;

    protected function setUp(): void
    {
        parent::setUp();
        config(['students.docs_disk' => 'local', 'students.student_default_password' => self::DEFAULT_PASSWORD]);
        Storage::fake('local');

        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id]);
        $this->student = Student::create([
            'student_code' => '0022909', 'batch_id' => Batch::create(['code' => 'G12', 'name_en' => 'G12'])->id,
            'name_kh' => 'សុខ ដារ៉ា', 'name_en' => 'Sok Dara', 'gender' => 'M', 'date_of_birth' => '2005-04-12',
            'shift_id' => Shift::where('code', 'MOR')->value('id'), 'major_id' => $major->id, 'phone' => '012 111 222',
            'campus_id' => Campus::create(['code' => 'MAIN', 'name_en' => 'Main'])->id, 'status' => 'new',
        ]);
    }

    private function login(string $password = self::DEFAULT_PASSWORD, string $code = '0022909')
    {
        return $this->postJson('/api/public/docs/login', ['student_code' => $code, 'password' => $password]);
    }

    /** Signs in with the default password: the token of a signed-in student. */
    private function readyToken(string $code = '0022909'): string
    {
        return $this->login(self::DEFAULT_PASSWORD, $code)->assertOk()->json('token');
    }

    private function requestForm(array $overrides = []): array
    {
        return [
            'type' => 'drop_out',
            'student_id' => $this->student->id,
            'phone' => '098 765 432',
            'request_date' => now()->toDateString(),
            'reason' => 'Family moved to another province.',
            'attachment' => UploadedFile::fake()->create('letter.pdf', 200, 'application/pdf'),
            'acknowledged' => '1',
            ...$overrides,
        ];
    }

    private function submit(string $token, array $overrides = [])
    {
        return $this->withToken($token)->post('/api/public/docs/requests', $this->requestForm($overrides), ['Accept' => 'application/json']);
    }

    private function admin(): User
    {
        return User::where('email', 'admin@example.com')->firstOrFail();
    }

    public function test_student_signs_in_with_the_default_password(): void
    {
        $token = $this->login()->assertOk()->assertJsonPath('data.registrations.0.name_en', 'Sok Dara')->json('token');
        $this->withToken($token)->getJson('/api/public/docs/requests')->assertOk();

        // Again later (another phone): same password, same account.
        $this->login()->assertOk();
        $this->assertSame(1, StudentPortalAccount::count());

        // There is no password change.
        $this->withToken($token)->postJson('/api/public/docs/password', ['password' => 'x'])->assertNotFound();
    }

    public function test_password_comes_from_config(): void
    {
        config(['students.student_default_password' => 'other-secret']);
        $this->login()->assertUnprocessable();
        $this->login('other-secret')->assertOk();
    }

    public function test_unknown_id_or_wrong_password_is_refused_with_one_message(): void
    {
        $unknown = $this->login(self::DEFAULT_PASSWORD, '9999999')->assertUnprocessable()->json('errors.student_code.0');
        $wrong = $this->login('nope')->assertUnprocessable()->json('errors.student_code.0');
        $this->assertSame($unknown, $wrong);
        // Only the real ID gets a row, to count its wrong tries.
        $this->assertSame(1, StudentPortalAccount::count());
    }

    public function test_sign_in_is_rate_limited_per_student_id(): void
    {
        foreach (range(1, 10) as $i) {
            $this->login('wrong'.$i)->assertUnprocessable();
        }
        $this->login()->assertStatus(429);
    }

    public function test_student_sends_a_request_and_sees_it_in_history(): void
    {
        $token = $this->readyToken();

        $created = $this->submit($token)->assertCreated()
            ->assertJsonPath('data.status', 'pending')
            ->assertJsonPath('data.phone', '098 765 432')
            ->assertJsonPath('data.student.student_code', '0022909');
        $this->assertMatchesRegularExpression('/^DO-\d{4}-\d{5}$/', $created->json('data.reference'));
        $this->assertStringStartsWith('/docs/check/', $created->json('data.check_path'));

        $saved = StudentRequest::firstOrFail();
        Storage::disk('local')->assertExists($saved->attachment_path);
        // The student record's phone is not changed by the form.
        $this->assertSame('012 111 222', $this->student->refresh()->phone);

        $this->withToken($token)->getJson('/api/public/docs/requests')->assertOk()->assertJsonCount(1, 'data');

        // The QR code page shows the status, without the reason or phone.
        $check = $this->getJson('/api/public/docs-check/'.$saved->public_token)->assertOk()->assertJsonPath('data.status', 'pending');
        $this->assertArrayNotHasKey('reason', $check->json('data'));
        $this->assertArrayNotHasKey('phone', $check->json('data'));
        $this->getJson('/api/public/docs-check/'.str_repeat('a', 40))->assertNotFound();
    }

    public function test_every_field_is_required(): void
    {
        $token = $this->readyToken();

        $this->withToken($token)->postJson('/api/public/docs/requests', ['type' => 'drop_out', 'student_id' => $this->student->id])
            ->assertUnprocessable()
            ->assertJsonValidationErrors(['phone', 'request_date', 'reason', 'attachment', 'acknowledged']);

        $this->submit($token, ['attachment' => UploadedFile::fake()->create('virus.exe', 10, 'application/octet-stream')])
            ->assertUnprocessable()->assertJsonValidationErrors('attachment');
        $this->submit($token, ['attachment' => UploadedFile::fake()->create('big.pdf', 6000, 'application/pdf')])
            ->assertUnprocessable()->assertJsonValidationErrors('attachment');
        $this->assertSame(0, StudentRequest::count());
    }

    public function test_long_leave_needs_a_return_date_at_least_two_days_after_the_request_date(): void
    {
        $token = $this->readyToken();
        $day = fn (int $days) => now()->addDays($days)->toDateString();
        $longLeave = fn (array $extra) => $this->submit($token, ['type' => 'long_leave', 'request_date' => $day(0), ...$extra]);

        $longLeave([])->assertUnprocessable()->assertJsonValidationErrors('return_date');
        $longLeave(['return_date' => $day(0)])->assertUnprocessable()->assertJsonValidationErrors('return_date');
        $longLeave(['return_date' => $day(1)])->assertUnprocessable()->assertJsonValidationErrors('return_date');
        $this->assertSame(0, StudentRequest::count());

        // Exactly 2 days later is the earliest allowed; there is no longest leave.
        $longLeave(['return_date' => $day(2)])->assertCreated()->assertJsonPath('data.return_date', $day(2));
    }

    public function test_long_leave_has_no_longest_leave_and_drop_out_ignores_the_return_date(): void
    {
        $token = $this->readyToken();
        $this->submit($token, ['type' => 'long_leave', 'return_date' => now()->addYears(3)->toDateString()])->assertCreated();

        $this->submit($token, ['return_date' => now()->toDateString()])->assertCreated()->assertJsonPath('data.return_date', null);
    }

    public function test_a_second_pending_request_of_the_same_type_is_refused(): void
    {
        $token = $this->readyToken();
        $this->submit($token)->assertCreated();
        $this->submit($token)->assertUnprocessable()->assertJsonValidationErrors('type');

        // Another type is fine.
        $this->submit($token, ['type' => 'long_leave', 'return_date' => now()->addMonth()->toDateString()])->assertCreated()->assertJsonPath('data.reference', fn ($ref) => str_starts_with($ref, 'LL-'));
        $this->assertSame(2, StudentRequest::count());
        $this->assertCount(2, Storage::disk('local')->allFiles());
    }

    public function test_student_cannot_send_for_or_read_another_students_registration(): void
    {
        $other = Student::create([
            'student_code' => '0033333', 'batch_id' => $this->student->batch_id, 'name_kh' => 'ស', 'name_en' => 'Other',
            'gender' => 'F', 'date_of_birth' => '2005-01-01', 'shift_id' => $this->student->shift_id,
            'major_id' => $this->student->major_id, 'campus_id' => $this->student->campus_id, 'status' => 'new',
        ]);
        $token = $this->readyToken();
        $this->submit($token, ['student_id' => $other->id])->assertUnprocessable()->assertJsonValidationErrors('student_id');

        // The other student's request and attachment stay out of reach.
        $otherToken = $this->readyToken('0033333');
        $this->submit($otherToken, ['student_id' => $other->id])->assertCreated();
        $otherRequest = StudentRequest::where('student_id', $other->id)->firstOrFail();

        $this->withToken($token)->get('/api/public/docs/requests/'.$otherRequest->id.'/attachment', ['Accept' => 'application/json'])->assertNotFound();
        $this->withToken($token)->getJson('/api/public/docs/requests')->assertJsonCount(0, 'data');
    }

    public function test_portal_refuses_missing_or_staff_credentials(): void
    {
        $this->getJson('/api/public/docs/requests')->assertUnauthorized();
        // A staff session is not a student sign-in.
        $this->actingAs($this->admin())->getJson('/api/public/docs/requests')->assertUnauthorized();
    }

    public function test_staff_approve_with_the_approvers_name(): void
    {
        $this->submit($this->readyToken())->assertCreated();
        $request = StudentRequest::firstOrFail();

        $this->actingAs($this->admin())->getJson('/api/digital-docs/requests?type=drop_out')
            ->assertOk()->assertJsonPath('counts.pending', 1)->assertJsonPath('data.0.phone_on_file', '012 111 222');

        $this->putJson("/api/digital-docs/requests/{$request->id}/decision", ['status' => 'approved'])
            ->assertUnprocessable()->assertJsonValidationErrors('decided_by_name');

        $this->putJson("/api/digital-docs/requests/{$request->id}/decision", ['status' => 'approved', 'decided_by_name' => 'Dr. Chan Vanna'])
            ->assertOk()->assertJsonPath('data.status', 'approved')->assertJsonPath('data.decided_by_name', 'Dr. Chan Vanna');

        $this->get("/api/digital-docs/requests/{$request->id}/attachment")->assertOk();
        $this->getJson('/api/digital-docs/requests?status=approved')->assertJsonCount(1, 'data');

        // The decision is kept in the student's Change log.
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentRequest', 'record_id' => $request->id, 'event' => 'updated']);
    }

    public function test_staff_without_permission_is_refused(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->getJson('/api/digital-docs/requests')->assertForbidden();
        $this->actingAs($staff)->putJson('/api/digital-docs/requests/1/decision', ['status' => 'approved', 'decided_by_name' => 'x'])->assertForbidden();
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

    public function test_staff_export_the_list_as_excel(): void
    {
        $this->submit($this->readyToken())->assertCreated();
        $this->submit($this->readyToken(), ['type' => 'long_leave', 'return_date' => now()->addDays(30)->toDateString(), 'reason' => 'Surgery and rest.'])->assertCreated();

        $response = $this->actingAs($this->admin())->get('/api/digital-docs/requests/export?type=drop_out&status=all')->assertOk()->assertDownload();
        $text = $this->xlsxText($response);
        foreach (['Request no.', 'Drop Out', '0022909', 'Sok Dara', 'Family moved to another province.', 'Waiting for review'] as $expected) {
            $this->assertStringContainsString($expected, $text);
        }
        // Same filter as on screen: the Long Leave request is not in the Drop Out file.
        $this->assertStringNotContainsString('Surgery and rest.', $text);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'StudentRequestExport', 'event' => 'exported']);

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->get('/api/digital-docs/requests/export')->assertForbidden();
    }
}
