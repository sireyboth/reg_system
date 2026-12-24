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
use App\Models\StudentRequest;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\Client\ConnectionException;
use Illuminate\Http\Client\Request;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Exceptions;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Storage;
use Tests\TestCase;

class StaffAlertTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private const TOKEN = '123:secret-token';

    private Student $student;

    protected function setUp(): void
    {
        parent::setUp();
        config([
            'students.docs_disk' => 'local',
            'students.docs_default_password' => 'secret',
            'services.telegram' => ['bot_token' => self::TOKEN, 'staff_chat_id' => '-100555', 'staff_url' => 'http://localhost:3000'],
        ]);
        Storage::fake('local');
        Http::preventStrayRequests();

        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $this->student = Student::create([
            'student_code' => '0022909', 'name_kh' => 'សុខ ដារ៉ា', 'name_en' => 'Sok Dara', 'gender' => 'M', 'date_of_birth' => '2005-04-12',
            'major_id' => Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => $faculty->id])->id,
            'batch_id' => Batch::create(['code' => 'G12', 'name_en' => 'G12'])->id,
            'campus_id' => Campus::create(['code' => 'MAIN', 'name_en' => 'Main'])->id,
            'shift_id' => Shift::where('code', 'MOR')->value('id'), 'status' => 'new',
        ]);
    }

    private function sendRequest(array $overrides = [])
    {
        $token = $this->postJson('/api/public/docs/login', ['student_code' => '0022909', 'password' => 'secret'])->json('token');

        return $this->withToken($token)->post('/api/public/docs/requests', [
            'type' => 'drop_out',
            'student_id' => $this->student->id,
            'phone' => '098 765 432',
            'request_date' => now()->toDateString(),
            'reason' => 'Family moved to another province.',
            'attachment' => UploadedFile::fake()->create('letter.pdf', 200, 'application/pdf'),
            'acknowledged' => '1',
            ...$overrides,
        ], ['Accept' => 'application/json']);
    }

    private function makeContract()
    {
        return $this->actingAs(User::where('email', 'admin@example.com')->firstOrFail())->post('/api/digital-docs/contracts', [
            'student_id' => $this->student->id,
            'academic_year_id' => AcademicYear::firstOrCreate(['code' => '2025-2026'], ['name_en' => '2025-2026'])->id,
            'year_level' => 1,
            'semester' => 1,
            'phone' => '098 765 432',
            'contract_date' => now()->toDateString(),
            'acknowledgement' => 'Stopped studying.',
            'promise' => 'Come back next term.',
        ], ['Accept' => 'application/json']);
    }

    /** The text of every message sent to the staff group. */
    private function sentTexts(): array
    {
        return Http::recorded()->map(fn (array $pair) => $pair[0]['text'])->all();
    }

    public function test_alerts_leave_out_private_details_except_the_drop_out_reason(): void
    {
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true])]);

        $this->sendRequest()->assertCreated();
        $this->sendRequest(['type' => 'long_leave', 'return_date' => now()->addMonth()->toDateString()])->assertCreated();

        Http::assertSentCount(2);
        Http::assertSent(fn (Request $r) => $r->url() === 'https://api.telegram.org/bot'.self::TOKEN.'/sendMessage' && $r['chat_id'] === '-100555');

        [$dropOut, $longLeave] = $this->sentTexts();
        $reference = StudentRequest::orderBy('id')->firstOrFail()->reference;
        foreach (['🔴 <b>NEW DROP OUT REQUEST</b>', "<code>{$reference}</code>", "👤 <b>សុខ ដារ៉ា</b>\n<b>Sok Dara</b>\nID: <code>0022909</code>", "🎓 Computer Science\nBatch G12", '📍 Main', 'Review request: http://localhost:3000/digital-docs/drop-out'] as $expected) {
            $this->assertStringContainsString($expected, $dropOut);
        }
        $this->assertStringContainsString('🟠 <b>NEW LONG LEAVE REQUEST</b>', $longLeave);
        $this->assertStringContainsString('→ '.now()->addMonth()->format('j M Y').'</b> (', $longLeave);
        $this->assertStringNotContainsString('098 765 432', $dropOut.$longLeave);
        $this->assertStringContainsString("📝 <b>Reason</b>\nFamily moved to another province.", $dropOut);
        $this->assertStringNotContainsString('Family moved', $longLeave);
    }

    public function test_a_public_https_site_gets_a_button_and_names_are_escaped(): void
    {
        config(['services.telegram.staff_url' => 'https://reg.test']);
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true])]);
        $this->student->update(['name_en' => 'Sok <Dara> & Co']);

        $this->sendRequest()->assertCreated();

        Http::assertSent(fn (Request $r) => $r['parse_mode'] === 'HTML'
            && $r['reply_markup']['inline_keyboard'][0][0]['url'] === 'https://reg.test/digital-docs/drop-out'
            && str_contains($r['text'], 'Sok &lt;Dara&gt; &amp; Co')
            && ! str_contains($r['text'], 'https://'));
    }

    public function test_staff_are_alerted_of_a_new_contract(): void
    {
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true])]);

        $this->makeContract()->assertCreated();

        Http::assertSentCount(1);
        $text = $this->sentTexts()[0];
        foreach (['🔵 <b>NEW CONTRACT</b>', StudentContract::firstOrFail()->reference, 'ID: <code>0022909</code>', 'Year 1, Semester 1', '✍️ Made by ', 'Open contracts: http://localhost:3000/digital-docs/contracts'] as $expected) {
            $this->assertStringContainsString($expected, $text);
        }
    }

    public function test_a_refused_request_or_contract_sends_no_alert(): void
    {
        Http::fake(['api.telegram.org/*' => Http::response(['ok' => true])]);
        $this->sendRequest()->assertCreated();
        $this->makeContract()->assertCreated();

        // Already pending, already has a contract.
        $this->sendRequest()->assertUnprocessable();
        $this->makeContract()->assertUnprocessable();

        Http::assertSentCount(2);
    }

    public function test_nothing_is_sent_until_the_bot_is_set_up(): void
    {
        config(['services.telegram.bot_token' => '']);
        Http::fake();

        $this->sendRequest()->assertCreated();

        Http::assertNothingSent();
    }

    public function test_the_request_is_saved_when_telegram_fails_and_the_token_is_not_logged(): void
    {
        Exceptions::fake();
        Http::fake(fn () => throw new ConnectionException('Timed out for https://api.telegram.org/bot'.self::TOKEN.'/sendMessage'));

        $this->sendRequest()->assertCreated();

        $this->assertSame(1, StudentRequest::count());
        Exceptions::assertReported(fn (\RuntimeException $e) => str_contains($e->getMessage(), 'Telegram alert for DO-')
            && ! str_contains($e->getMessage(), self::TOKEN));
    }
}
