<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\CertificateRecord;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Letter;
use App\Models\LetterCounter;
use App\Models\LetterReissueRequest;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Permission;
use App\Models\Province;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use App\Services\Letters\LetterExporter;
use App\Services\Letters\LetterNumbering;
use Carbon\Carbon;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Testing\TestResponse;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Tests\TestCase;

class OutgoingLettersTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $tk;

    private Student $student;

    private CertificateRecord $record;

    protected function setUp(): void
    {
        parent::setUp();
        $this->allowEveryDocument();

        // 5 Jan 2026, 10:00 in Phnom Penh.
        Carbon::setTestNow(Carbon::parse('2026-01-05 10:00:00', 'Asia/Phnom_Penh'));

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['code' => 'FST', 'name_en' => 'Science']);
        $major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'name_kh' => 'វិទ្យាសាស្ត្រកុំព្យូទ័រ', 'faculty_id' => $faculty->id]);
        $this->tk = Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork']);
        Campus::create(['code' => 'SMC', 'name_en' => 'Samdech Techo Hun Sen Campus']);
        $batch = Batch::create(['code' => 'B20', 'name_en' => 'Batch 20', 'start_year' => 2020]);
        $this->student = Student::factory()->create([
            'student_code' => '0022909', 'name_en' => 'Sok Dara', 'gender' => 'M', 'phone' => '012345678',
            'major_id' => $major->id, 'batch_id' => $batch->id, 'campus_id' => $this->tk->id,
            'degree_type_id' => DegreeType::where('code', 'BACH')->value('id'),
            // Everything a certificate letter requires, so the plain take() works.
            'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា',
            'place_of_birth_en' => 'Phnom Penh', 'current_address_en' => 'Toul Kork, Phnom Penh', 'academic_year' => '2020-2024',
        ]);
        // Letters take their details from a certificate record: the one place they are typed.
        $this->record = CertificateRecord::create([
            'student_code' => '0022909', 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា',
            'gender' => 'M', 'date_of_birth' => '2000-01-02', 'nationality' => 'Khmer',
            'place_of_birth_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'),
            'current_address_province_id' => Province::where('code', 'KANDAL')->value('id'), 'batch' => 'B20', 'major' => 'Computer Science', 'degree' => 'Bachelor',
            'academic_year' => '2020-2024',
        ]);
        // A type that is not a certificate: needs none of the required fields.
        LookupOption::create(['type' => 'letter_type', 'code' => 'general', 'name_en' => 'General letter']);
    }

    /** A second user who may approve reissues (the requester can never approve their own). */
    private function approver(): User
    {
        $role = Role::create(['name' => 'Letter approver']);
        $role->permissions()->sync(Permission::whereIn('key', ['letters.view', 'letters.update', 'letters.approve_reissue'])->pluck('id'));
        $user = User::create(['name' => 'Approver', 'email' => 'approver@example.com', 'password' => 'Secret@12345', 'is_active' => true]);
        $user->roles()->attach($role->id);

        return $user;
    }

    private function done(array $letter): array
    {
        return $this->actingAs($this->admin)->putJson("/api/letters/{$letter['id']}/status", ['status' => 'done'])->assertOk()->json('data');
    }

    private function take422(array $overrides): TestResponse
    {
        return $this->actingAs($this->admin)->postJson('/api/letters', [
            'letter_type' => 'transcript', 'certificate_record_id' => $this->record->id, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Test President', ...$overrides,
        ])->assertUnprocessable();
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function take(array $overrides = []): array
    {
        return $this->actingAs($this->admin)->postJson('/api/letters', [
            'letter_type' => 'transcript', 'certificate_record_id' => $this->record->id, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Test President', ...$overrides,
        ])->assertCreated()->json('data');
    }

    // ---- Numbering --------------------------------------------------------------------------------

    public function test_each_take_gets_the_next_number_and_a_four_digit_reference(): void
    {
        $first = $this->take();
        $second = $this->take();

        $this->assertSame([1, 2], [$first['number'], $second['number']]);
        $this->assertSame('0001/26', $first['reference']);
        $this->assertSame('1713/26', Letter::format(1713, 2026));
    }

    /**
     * Real simultaneity needs a database server with row locks (MySQL / Postgres); SQLite, used here, has none.
     * This checks what can be checked without one: the number comes from the counter row (not max()+1), two
     * takes never return the same number, and the unique (year, number) index rejects any duplicate.
     */
    public function test_two_takes_never_get_the_same_number(): void
    {
        $numbering = app(LetterNumbering::class);

        $numbers = [$numbering->take(2026), $numbering->take(2026)];
        $this->assertCount(2, array_unique($numbers));

        // The counter, not the letters table, decides the number: a gap left by a cancelled/odd row is never filled.
        LetterCounter::whereKey(2026)->update(['last_number' => 50]);
        $this->assertSame(51, $numbering->take(2026));

        $this->take();
        $this->expectException(UniqueConstraintViolationException::class);
        Letter::create(['year' => 2026, 'number' => Letter::where('year', 2026)->max('number'), 'status' => 'in_progress']);
    }

    public function test_a_cancelled_number_is_never_reused_and_letters_cannot_be_deleted(): void
    {
        $this->take();
        $second = $this->take();
        $this->take();

        $this->actingAs($this->admin)->postJson("/api/letters/{$second['id']}/cancel", ['reason' => 'Wrong student'])
            ->assertOk()->assertJsonPath('data.status', 'cancelled')->assertJsonPath('data.number', 2);

        $this->assertSame(4, $this->take()['number']);
        $this->assertSame(4, Letter::count());

        $this->actingAs($this->admin)->deleteJson("/api/letters/{$second['id']}")->assertStatus(405);
        // A cancelled letter keeps its number but cannot be edited or reopened.
        $this->actingAs($this->admin)->putJson("/api/letters/{$second['id']}/status", ['status' => 'done'])->assertUnprocessable();
        $this->actingAs($this->admin)->postJson("/api/letters/{$second['id']}/cancel", [])->assertUnprocessable();
    }

    public function test_the_year_rollover_starts_again_at_0001_in_cambodian_time(): void
    {
        Carbon::setTestNow(Carbon::parse('2026-12-31 23:00:00', 'Asia/Phnom_Penh'));
        $this->take();
        $this->take();

        // 18:30 UTC on 31 Dec is already 1 January in Phnom Penh.
        Carbon::setTestNow(Carbon::parse('2026-12-31 18:30:00', 'UTC'));
        $letter = $this->take();

        $this->assertSame('0001/27', $letter['reference']);
        $this->assertSame(2027, $letter['year']);
        $this->assertSame(2, LetterCounter::whereKey(2026)->value('last_number'));
    }

    public function test_the_starting_number_for_a_year_can_be_set_but_not_below_used_numbers(): void
    {
        $this->actingAs($this->admin)->putJson('/api/letters/numbering', ['year' => 2026, 'start' => 1713])
            ->assertOk()->assertJsonPath('data.next', '1713/26');
        $this->assertSame(1713, $this->take()['number']);

        $this->actingAs($this->admin)->putJson('/api/letters/numbering', ['year' => 2026, 'start' => 100])
            ->assertUnprocessable()->assertJsonValidationErrors('start');
        $this->assertSame(1714, $this->take()['number']);
    }

    // ---- Letters ------------------------------------------------------------------------------------

    public function test_the_letter_keeps_a_snapshot_of_the_certificate_record(): void
    {
        $letter = $this->take();

        $this->assertSame('Sok Dara', $letter['person']['name']);
        $this->assertSame('0022909', $letter['person']['student_code']);
        $this->assertSame('B20', $letter['person']['batch']);
        $this->assertSame('Computer Science', $letter['person']['major']);
        $this->assertSame('Phnom Penh', $letter['person']['place_of_birth_en']);
        $this->assertSame('2020-2024', $letter['person']['academic_year']);

        $this->assertSame($this->record->id, $letter['certificate_record_id']);

        // Editing the certificate record later never changes an old letter.
        $this->record->update(['en_surname' => 'Changed', 'academic_year' => '2021-2025']);
        $this->actingAs($this->admin)->getJson("/api/letters/{$letter['id']}")
            ->assertJsonPath('data.person.name', 'Sok Dara')
            ->assertJsonPath('data.person.academic_year', '2020-2024');
        // ...and the next letter takes the new values.
        $this->assertSame('Changed Dara', $this->take()['person']['name']);
    }

    public function test_a_number_is_blocked_while_a_required_field_is_empty_and_is_not_burned(): void
    {
        $this->record->update(['en_surname' => null, 'academic_year' => null, 'nationality' => null]);

        $response = $this->take422([]);
        $response->assertJsonValidationErrors(['fields.en_surname', 'fields.academic_year', 'fields.nationality']);
        $this->assertSame(0, Letter::count());
        $this->assertSame(0, app(LetterNumbering::class)->last(2026)); // the failed attempt did not take a number

        // A Copy of a certificate needs them too; a letter of another type does not.
        $this->take422(['letter_type' => 'copy', 'copy_of_type' => 'transcript'])->assertJsonValidationErrors('fields.en_surname');
        $this->assertSame(1, $this->take(['letter_type' => 'general'])['number']);
    }

    public function test_details_sent_with_the_request_are_ignored_and_nothing_is_written_to_the_record(): void
    {
        // The certificate record is the only place the details are typed: a `fields` payload changes neither letter nor record.
        $letter = $this->take(['fields' => ['en_surname' => 'Typed', 'academic_year' => '1999-2003']]);

        $this->assertSame('Sok Dara', $letter['person']['name']);
        $this->assertSame('2020-2024', $letter['person']['academic_year']);
        $this->assertSame('Sok', $this->record->fresh()->en_surname);
        $this->assertFalse(ActivityLog::where('record_type', 'CertificateRecord')->where('record_id', $this->record->id)->where('event', 'updated')->exists());
    }

    public function test_the_one_time_check_previews_the_block_without_taking_a_number(): void
    {
        $query = ['certificate_record_id' => $this->record->id, 'letter_type' => 'foundation'];
        $this->actingAs($this->admin)->getJson('/api/letters/one-time-check?'.http_build_query($query))
            ->assertOk()->assertJsonPath('data.blocked', false);

        $first = $this->take(['letter_type' => 'foundation']);

        $this->actingAs($this->admin)->getJson('/api/letters/one-time-check?'.http_build_query($query))
            ->assertOk()->assertJsonPath('data.blocked', true)->assertJsonPath('data.existing.reference', $first['reference'])
            ->assertJsonPath('data.offer_copy', true);
        $this->assertSame(1, Letter::count());
        $this->assertSame(1, app(LetterNumbering::class)->last(2026)); // the preview took no number
    }

    // ---- Student fields -------------------------------------------------------------------------------

    public function test_the_new_student_fields_can_be_edited_and_are_in_the_excel_export(): void
    {
        $s = $this->student;
        $payload = [
            'student_code' => $s->student_code, 'batch_id' => $s->batch_id, 'name_kh' => $s->name_kh, 'name_en' => $s->name_en,
            'gender' => 'M', 'date_of_birth' => '2000-01-02', 'degree_type_id' => $s->degree_type_id, 'shift_id' => $s->shift_id,
            'major_id' => $s->major_id, 'campus_id' => $s->campus_id, 'intake_id' => $s->intake_id, 'status' => 'new',
            'registered_at' => '2020-10-01', 'nationality' => 'Khmer',
            'en_surname' => 'Chan', 'en_given_name' => 'Vireak', 'kh_surname' => 'ចាន់', 'kh_given_name' => 'វីរៈ',
            'place_of_birth_en' => 'Kampot', 'place_of_birth_kh' => 'កំពត', 'current_address_en' => 'Street 1', 'current_address_kh' => 'ផ្លូវ ១',
            'academic_year' => '2022-2026',
        ];

        $this->actingAs($this->admin)->putJson("/api/students/{$s->id}", $payload)->assertOk()
            ->assertJsonPath('data.en_surname', 'Chan')->assertJsonPath('data.kh_given_name', 'វីរៈ')
            ->assertJsonPath('data.place_of_birth_kh', 'កំពត')->assertJsonPath('data.current_address_en', 'Street 1')
            ->assertJsonPath('data.academic_year', '2022-2026');

        $response = $this->actingAs($this->admin)->get('/api/students/export')->assertOk();
        $copy = tempnam(sys_get_temp_dir(), 'exp').'.xlsx';
        copy($response->getFile()->getPathname(), $copy);
        $rows = $this->readSheet(file_get_contents($copy));
        $header = array_flip($rows[0]);
        foreach (['English Surname' => 'Chan', 'Khmer Given Name' => 'វីរៈ', 'Place of Birth (EN)' => 'Kampot', 'Current Address (KH)' => 'ផ្លូវ ១', 'Academic Year' => '2022-2026'] as $column => $value) {
            $this->assertSame($value, $rows[1][$header[$column]], $column);
        }
    }

    public function test_take_number_finds_a_certificate_record_by_id_or_name_for_letters_staff(): void
    {
        $role = Role::create(['name' => 'Letters clerk']);
        $role->permissions()->sync(Permission::whereIn('key', ['letters.view', 'letters.create'])->pluck('id'));
        $clerk = User::create(['name' => 'Clerk', 'email' => 'clerk@example.com', 'password' => 'Secret@12345', 'is_active' => true]);
        $clerk->roles()->attach($role->id);
        $clerk->campuses()->sync([$this->tk->id]);
        CertificateRecord::create(['student_code' => '555', 'en_surname' => 'Chan', 'kh_surname' => 'ចាន់']);

        foreach (['0022909', 'sok', 'សុខ'] as $term) {
            $this->actingAs($clerk)->getJson('/api/certificate-records?search='.urlencode($term))->assertOk()
                ->assertJsonCount(1, 'data')->assertJsonPath('data.0.id', $this->record->id)->assertJsonPath('data.0.missing', []);
        }
        // Reading is not editing.
        $this->actingAs($clerk)->putJson("/api/certificate-records/{$this->record->id}", ['student_code' => '0022909'])->assertForbidden();
    }

    public function test_a_number_is_blocked_while_the_degree_is_not_associate_or_bachelor(): void
    {
        $this->record->update(['degree' => 'Diploma']);

        $this->take422([])->assertJsonValidationErrors(['fields.degree']);
        $this->assertSame(0, Letter::count());
    }

    public function test_the_one_time_rule_counts_per_certificate_record(): void
    {
        $other = CertificateRecord::create([...$this->record->only(CertificateRecord::FIELDS), 'student_code' => '0033333', 'date_of_birth' => '2000-01-02']);

        $first = $this->take(['letter_type' => 'foundation']);
        $this->take422(['letter_type' => 'foundation'])->assertJsonPath('existing.reference', $first['reference']);

        // Another record is a different person: its own Foundation is allowed, and it cannot copy the first one's.
        $this->take(['letter_type' => 'foundation', 'certificate_record_id' => $other->id]);
        $this->take422(['letter_type' => 'copy', 'copy_of_type' => 'pro_certificate_ba', 'certificate_record_id' => $other->id])->assertJsonPath('code', 'copy_without_original');

        $this->actingAs($this->admin)->getJson("/api/certificate-records/{$this->record->id}")->assertOk()
            ->assertJsonCount(1, 'data.letters')->assertJsonPath('data.letters.0.reference', $first['reference']);
    }

    // ---- One-time documents ---------------------------------------------------------------------------

    public function test_a_second_foundation_is_blocked_with_the_existing_number_and_a_copy_offer(): void
    {
        $first = $this->take(['letter_type' => 'foundation']);

        $this->take422(['letter_type' => 'foundation'])
            ->assertJsonPath('code', 'one_time_exists')
            ->assertJsonPath('offer_copy', true)
            ->assertJsonPath('existing.reference', $first['reference'])
            ->assertJsonPath('existing.issue_date', '2026-01-05');
        $this->assertSame(1, Letter::count());
        $this->assertSame(1, app(LetterNumbering::class)->last(2026));
    }

    public function test_a_foundation_after_a_cancelled_one_is_allowed_and_aa_and_ba_are_separate(): void
    {
        $first = $this->take(['letter_type' => 'foundation']);
        $this->actingAs($this->admin)->postJson("/api/letters/{$first['id']}/cancel", ['reason' => 'Wrong student'])->assertOk();

        $this->take(['letter_type' => 'foundation']); // Cancelled does not count
        $this->take(['letter_type' => 'pro_certificate_aa']);
        $this->take(['letter_type' => 'pro_certificate_ba']);
        $this->take422(['letter_type' => 'pro_certificate_aa']);
        $this->take422(['letter_type' => 'pro_certificate_ba']);

        // A transcript is not a one-time document.
        $this->take();
        $this->take();
    }

    public function test_a_copy_of_a_one_time_document_needs_the_original_to_be_done(): void
    {
        $this->take422(['letter_type' => 'copy', 'copy_of_type' => 'foundation'])->assertJsonPath('code', 'copy_without_original');

        $original = $this->take(['letter_type' => 'foundation']);
        $this->take422(['letter_type' => 'copy', 'copy_of_type' => 'foundation'])->assertJsonPath('code', 'original_not_done');

        $this->done($original);
        $this->take(['letter_type' => 'copy', 'copy_of_type' => 'foundation']);
        $this->take(['letter_type' => 'copy', 'copy_of_type' => 'foundation']); // as many copies as needed
    }

    public function test_a_done_one_time_letter_cannot_just_be_cancelled(): void
    {
        $letter = $this->done($this->take(['letter_type' => 'original_certificate']));

        $this->actingAs($this->admin)->postJson("/api/letters/{$letter['id']}/cancel", ['reason' => 'Oops'])->assertUnprocessable();
        $this->assertSame('done', Letter::find($letter['id'])->status);
    }

    // ---- Reissue --------------------------------------------------------------------------------------

    private function requestReissue(array $letter, ?User $by = null): array
    {
        return $this->actingAs($by ?? $this->admin)->postJson("/api/letters/{$letter['id']}/reissue", ['reason' => 'lost', 'note' => 'Lost in the mail'])
            ->assertOk()->json('data');
    }

    public function test_a_reissue_needs_a_done_one_time_letter_and_takes_no_number_until_approved(): void
    {
        $open = $this->take(['letter_type' => 'foundation']);
        $this->actingAs($this->admin)->postJson("/api/letters/{$open['id']}/reissue", ['reason' => 'lost'])->assertUnprocessable(); // not Done yet
        $this->actingAs($this->admin)->postJson("/api/letters/{$open['id']}/reissue", [])->assertUnprocessable()->assertJsonValidationErrors('reason');

        $transcript = $this->done($this->take());
        $this->actingAs($this->admin)->postJson("/api/letters/{$transcript['id']}/reissue", ['reason' => 'lost'])->assertUnprocessable(); // not one-time

        $this->done($open);
        $pending = $this->requestReissue($open);

        $this->assertSame('reissue_pending', $pending['status']);
        $this->assertSame('lost', $pending['pending_reissue']['reason']);
        $this->assertSame(2, Letter::count()); // no new number yet
        // Nothing can be done to a letter waiting for a decision, and a second request is refused.
        $this->actingAs($this->admin)->postJson("/api/letters/{$open['id']}/cancel", ['reason' => 'x'])->assertUnprocessable();
        $this->actingAs($this->admin)->postJson("/api/letters/{$open['id']}/reissue", ['reason' => 'lost'])->assertUnprocessable();
    }

    public function test_the_requester_cannot_approve_and_only_the_permission_holder_can(): void
    {
        $letter = $this->done($this->take(['letter_type' => 'foundation']));
        $request = $this->requestReissue($letter)['pending_reissue'];

        // The admin has every permission, but asked for it themselves.
        $this->actingAs($this->admin)->postJson("/api/letters/reissue-requests/{$request['id']}/approve")->assertUnprocessable()->assertJsonValidationErrors('request');

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->postJson("/api/letters/reissue-requests/{$request['id']}/approve")->assertForbidden();
        $this->actingAs($staff)->postJson("/api/letters/reissue-requests/{$request['id']}/reject", ['reason' => 'No'])->assertForbidden();

        $this->assertSame('reissue_pending', Letter::find($letter['id'])->status);
        $this->assertSame(1, Letter::count());
    }

    public function test_approval_creates_a_new_numbered_letter_and_marks_the_old_one_replaced(): void
    {
        $old = $this->done($this->take(['letter_type' => 'foundation']));
        $request = $this->requestReissue($old)['pending_reissue'];

        $approver = $this->approver();
        $this->record->update(['academic_year' => '2021-2025']);
        $new = $this->actingAs($approver)->postJson("/api/letters/reissue-requests/{$request['id']}/approve")->assertCreated()->json('data');

        $this->assertSame(2, $new['number']);
        $this->assertSame('in_progress', $new['status']);
        $this->assertSame('foundation', $new['letter_type']);
        $this->assertSame($old['reference'], $new['replaces']['reference']);
        $this->assertSame('2021-2025', $new['person']['academic_year']); // fresh snapshot

        $oldNow = $this->actingAs($approver)->getJson("/api/letters/{$old['id']}")->assertOk()->json('data');
        $this->assertSame('replaced', $oldNow['status']);
        $this->assertSame($new['reference'], $oldNow['replaced_by']['reference']);
        $this->assertSame('2020-2024', $oldNow['person']['academic_year']);  // the old one keeps what it printed
        $this->assertSame(['approved', $new['reference'], 'Approver', $this->admin->name], [
            $oldNow['reissue_requests'][0]['status'], $oldNow['reissue_requests'][0]['new_letter']['reference'],
            $oldNow['reissue_requests'][0]['decided_by'], $oldNow['reissue_requests'][0]['requested_by'],
        ]);

        // The replacement is now the student's one Foundation; the Replaced one does not count.
        $this->take422(['letter_type' => 'foundation']);
        // A decided request cannot be decided again.
        $this->actingAs($approver)->postJson("/api/letters/reissue-requests/{$request['id']}/approve")->assertUnprocessable();
        $this->assertTrue(ActivityLog::where('record_type', 'LetterReissueRequest')->exists());
    }

    public function test_a_rejected_reissue_changes_nothing_and_keeps_the_reason(): void
    {
        $old = $this->done($this->take(['letter_type' => 'foundation']));
        $request = $this->requestReissue($old)['pending_reissue'];

        $approver = $this->approver();
        $this->actingAs($approver)->postJson("/api/letters/reissue-requests/{$request['id']}/reject", [])->assertUnprocessable();
        $this->actingAs($approver)->postJson("/api/letters/reissue-requests/{$request['id']}/reject", ['reason' => 'Still valid'])->assertOk()->assertJsonPath('data.status', 'done');

        $this->assertSame(1, Letter::count());
        $this->assertSame(1, app(LetterNumbering::class)->last(2026));
        $row = LetterReissueRequest::find($request['id']);
        $this->assertSame(['rejected', 'Still valid', $approver->id], [$row->status, $row->rejection_reason, $row->decided_by]);

        // The letter can be reissued again later.
        $this->requestReissue(['id' => $old['id']]);
    }

    public function test_a_letter_without_a_record_needs_a_recipient_and_a_copy_records_its_original(): void
    {
        $this->actingAs($this->admin)->postJson('/api/letters', ['letter_type' => 'transcript', 'campus_id' => $this->tk->id])
            ->assertUnprocessable()->assertJsonValidationErrors('recipient');

        $letter = $this->take(['certificate_record_id' => null, 'recipient' => 'Ministry of Education', 'subject' => 'Request', 'letter_type' => 'copy', 'copy_of_type' => 'general', 'urgent' => true, 'language' => 'khmer']);
        $this->assertSame('Ministry of Education', $letter['person']['name']);
        $this->assertSame('general', $letter['copy_of_type']);

        // A copy must say what it is a copy of; certificates and one-time documents are about a certificate record.
        $this->take422(['letter_type' => 'copy', 'copy_of_type' => null])->assertJsonValidationErrors('copy_of_type');
        $this->take422(['certificate_record_id' => null, 'recipient' => 'Someone'])->assertJsonValidationErrors('certificate_record_id');
        $this->take422(['certificate_record_id' => null, 'recipient' => 'Someone', 'letter_type' => 'foundation'])->assertJsonValidationErrors('certificate_record_id');

        // copy_of_type is dropped when the letter is not a copy.
        $this->assertNull($this->take(['copy_of_type' => 'foundation'])['copy_of_type']);
    }

    public function test_status_changes_and_edits_are_logged_against_the_certificate_record(): void
    {
        $letter = $this->take();
        $this->actingAs($this->admin)->putJson("/api/letters/{$letter['id']}/status", ['status' => 'done'])->assertOk()->assertJsonPath('data.status', 'done');

        $this->assertSame(2, ActivityLog::where('record_type', 'Letter')->where('subject_type', $this->record->getMorphClass())->where('subject_id', $this->record->id)->count());
        $this->actingAs($this->admin)->getJson("/api/letters/{$letter['id']}/activity")->assertOk()->assertJsonCount(2, 'data');
    }

    public function test_list_search_and_filters(): void
    {
        $a = $this->take();
        $b = $this->take(['certificate_record_id' => null, 'recipient' => 'ACME Ltd', 'letter_type' => 'general', 'urgent' => true]);
        $this->done($b);

        $ids = fn (string $query) => collect($this->actingAs($this->admin)->getJson("/api/letters?{$query}")->assertOk()->json('data'))->pluck('id')->all();

        $this->assertSame([$b['id'], $a['id']], $ids(''));
        $this->assertSame([$a['id']], $ids('search=0022909'));
        $this->assertSame([$a['id']], $ids('search=sok'));
        $this->assertSame([$b['id']], $ids('search=2/26'));
        $this->assertSame([$b['id']], $ids('search=acme'));
        $this->assertSame([$b['id']], $ids('urgent=1'));
        $this->assertSame([$b['id']], $ids('status=done'));
        $this->assertSame([$a['id']], $ids('letter_type=transcript'));
        $this->assertSame([$b['id'], $a['id']], $ids('month=2026-01'));
        $this->assertSame([], $ids('month=2026-02'));
        $this->assertSame([$a['id']], $ids("certificate_record_id={$this->record->id}"));
    }

    public function test_staff_without_permission_cannot_use_letters(): void
    {
        $staff = User::where('email', 'staff@example.com')->firstOrFail();

        $this->actingAs($staff)->getJson('/api/letters')->assertForbidden();
        $this->actingAs($staff)->postJson('/api/letters', [])->assertForbidden();
        $this->actingAs($staff)->getJson('/api/letters/export?month=2026-01')->assertForbidden();
    }

    public function test_a_new_letter_needs_who_signs_it(): void
    {
        $this->take422(['signer_position' => null, 'signer_name' => null])->assertJsonValidationErrors(['signer_position', 'signer_name']);
        $this->take422(['signer_position' => 'dean'])->assertJsonValidationErrors('signer_position');

        $letter = $this->take(['signer_position' => 'vice_president', 'signer_name' => 'Dr. Vice']);
        $this->assertSame('vice_president', $letter['signer_position']);
        $this->assertSame('Vice President', $letter['signer_position_name']);
        $this->assertSame('Im Saravuth', $letter['signer_name']);
    }

    public function test_a_position_fixes_the_signer_name_whatever_is_typed(): void
    {
        // The Director's name sent under "President" is replaced: a letter can never say President over another person.
        $letter = $this->take(['letter_type' => 'general', 'certificate_record_id' => null, 'recipient' => 'A', 'signer_position' => 'president', 'signer_name' => 'Chheang Sokea', 'signer_name_kh' => 'ឈាង សុខគា']);
        $this->assertSame(['Kieng Rotana, Ph.D.', 'បណ្ឌិត កៀង រតនា'], [$letter['signer_name'], $letter['signer_name_kh']]);

        $director = $this->take(['letter_type' => 'general', 'certificate_record_id' => null, 'recipient' => 'B', 'signer_position' => 'director', 'signer_name' => 'anything']);
        $this->assertSame(['Chheang Sokea', 'ឈាង សុខគា'], [$director['signer_name'], $director['signer_name_kh']]);

        // The Vice President's English name is fixed too (never the Director's), whatever is typed.
        $vice = $this->take(['letter_type' => 'general', 'certificate_record_id' => null, 'recipient' => 'C', 'signer_position' => 'vice_president', 'signer_name' => 'Chheang Sokea']);
        $this->assertSame(['Im Saravuth', 'អ៊ឹម សារ៉ាវុធ'], [$vice['signer_name'], $vice['signer_name_kh']]);

        // Editing a letter to another position changes the names with it.
        $fixed = $this->actingAs($this->admin)->putJson("/api/letters/{$letter['id']}", ['recipient' => 'A', 'signer_position' => 'director', 'signer_name' => 'x'])->assertOk()->json('data');
        $this->assertSame('Chheang Sokea', $fixed['signer_name']);

        $signers = collect($this->actingAs($this->admin)->getJson('/api/letters/numbering')->assertOk()->json('data.signers'))->keyBy('code');
        $this->assertSame('Chheang Sokea', $signers['director']['person_en']);
        $this->assertSame('Im Saravuth', $signers['vice_president']['person_en']);
    }

    public function test_an_old_letter_without_a_signer_can_still_be_edited_and_a_reissue_keeps_the_signer(): void
    {
        $letter = $this->take(['letter_type' => 'general', 'certificate_record_id' => null, 'recipient' => 'Someone']);
        Letter::whereKey($letter['id'])->update(['signer_position' => null, 'signer_name' => null]); // like an imported sheet row
        $this->actingAs($this->admin)->putJson("/api/letters/{$letter['id']}", ['recipient' => 'Someone', 'subject' => 'Edited'])->assertOk();
        $this->actingAs($this->admin)->putJson("/api/letters/{$letter['id']}", ['recipient' => 'Someone', 'signer_position' => 'president'])
            ->assertJsonValidationErrors('signer_name');

        $done = $this->done($this->take(['letter_type' => 'foundation', 'signer_position' => 'vice_president', 'signer_name' => 'Dr. Vice']));
        $request = $this->requestReissue($done)['pending_reissue'];
        $new = $this->actingAs($this->approver())->postJson("/api/letters/reissue-requests/{$request['id']}/approve")->assertCreated()->json('data');
        $this->assertSame(['vice_president', 'Im Saravuth'], [$new['signer_position'], $new['signer_name']]);
    }

    public function test_letter_types_are_an_academic_setup_list(): void
    {
        $this->assertSame(8, LookupOption::where('type', 'letter_type')->count());

        $this->actingAs($this->admin)->postJson('/api/setup/options', ['type' => 'letter_type', 'code' => 'recommendation', 'name_en' => 'Recommendation'])->assertCreated();
        $this->take(['letter_type' => 'recommendation']);

        // A type used by letters cannot be deleted.
        $id = LookupOption::where('code', 'recommendation')->value('id');
        $this->actingAs($this->admin)->deleteJson("/api/setup/options/{$id}")->assertUnprocessable();
    }

    // ---- Export -------------------------------------------------------------------------------------

    private function readSheet(string $content): array
    {
        $path = tempnam(sys_get_temp_dir(), 'x').'.xlsx';
        file_put_contents($path, $content);
        $reader = new XlsxReader;
        $reader->open($path);
        $rows = [];
        foreach ($reader->getSheetIterator() as $sheet) {
            foreach ($sheet->getRowIterator() as $row) {
                $rows[] = array_map(fn ($c) => $c->getValue(), $row->getCells());
            }
        }
        $reader->close();
        unlink($path);

        return $rows;
    }

    public function test_the_monthly_export_has_the_old_sheets_columns(): void
    {
        $sheet = ['N0', 'Number', 'Name', 'Sex', 'ID', 'Batch', 'Major', 'ឯកទេស', 'Faculty', 'Letter', 'Phone', 'Issue Date', 'Print List', 'Action', 'Remark', 'Campus', 'Other'];
        $this->assertSame($sheet, LetterExporter::SHEET_HEADERS);
        $this->assertSame($sheet, array_slice(LetterExporter::HEADERS, 0, 17)); // the old sheet's order first, new fields after

        $done = $this->take();
        $this->actingAs($this->admin)->putJson("/api/letters/{$done['id']}/status", ['status' => 'done']);
        $copy = $this->take(['letter_type' => 'copy', 'copy_of_type' => 'transcript', 'urgent' => true, 'language' => 'khmer', 'note' => 'Needs stamp']);
        $cancelled = $this->take(['certificate_record_id' => null, 'recipient' => 'ACME Ltd', 'letter_type' => 'general']);
        $this->actingAs($this->admin)->postJson("/api/letters/{$cancelled['id']}/cancel", ['reason' => 'Duplicate']);

        // A letter from another month is not in the file.
        Carbon::setTestNow(Carbon::parse('2026-02-03 10:00:00', 'Asia/Phnom_Penh'));
        $this->take();

        $this->record->update(['place_of_birth_province_id' => Province::where('code', 'SIEM_REAP')->value('id')]); // after the letters were taken
        $response = $this->actingAs($this->admin)->get('/api/letters/export?month=2026-01')->assertOk();
        $rows = $this->readSheet($response->streamedContent() ?: file_get_contents($response->baseResponse->getFile()->getPathname()));

        $this->assertSame(LetterExporter::HEADERS, $rows[0]);
        $this->assertCount(4, $rows); // header + 3 letters of January

        $this->assertSame([1, '0001/26', 'Sok Dara', 'M', '0022909', 'B20', 'Computer Science', null, null, 'Transcript', null, '2026-01-05', null, 'Done', '100%', 'TK', null], $this->trim(array_slice($rows[1], 0, 17)));
        // The extra columns hold the snapshot too, so a later record edit does not reach the export.
        $this->assertSame(['សុខ តារា', 'Phnom Penh', 'Kandal Province', '2020-2024', 'Bachelor'], [$rows[1][17], $rows[1][19], $rows[1][21], $rows[1][23], $rows[1][24]]);
        $this->assertSame('Copy', $rows[2][9]);
        $this->assertSame('Inprogress', $rows[2][13]);
        $this->assertSame('50%', $rows[2][14]);
        $this->assertSame('COPY (Transcript); ប្រញាប់; KHMER; Needs stamp', $rows[2][16]);
        $this->assertSame(['ACME Ltd', 'Cancelled'], [$rows[3][2], $rows[3][13]]);
    }

    private function trim(array $row): array
    {
        return array_map(fn ($v) => $v === '' ? null : $v, $row);
    }

    // ---- Import -------------------------------------------------------------------------------------

    private function sheet(array $rows): UploadedFile
    {
        $lines = [implode(',', LetterExporter::HEADERS)];
        foreach ($rows as $row) {
            $lines[] = implode(',', array_map(fn ($c) => '"'.str_replace('"', '""', (string) $c).'"', $row));
        }

        return UploadedFile::fake()->createWithContent('letters.csv', implode("\n", $lines));
    }

    public function test_import_skips_empty_rows_keeps_numbers_and_continues_the_counter(): void
    {
        //            N0   Number     Name        Sex  ID         Batch  Major  ឯកទេស Faculty Letter        Phone        Issue        Print  Action      Remark Campus Other
        $file = $this->sheet([
            ['1', '1712/26', 'Sok Dara', 'M', '0022909', 'B20', 'Computer Science', '', 'Science', 'Transcript', '', '2026-01-02', '', 'Done', '100%', 'TK', 'KHMER'],
            ['2', '1713/26', 'Chan Nita', 'F', '99999', 'B21', 'Law', '', 'Law', 'Pro. Certificate-BA', '098765432', '2026-01-03', '', 'Inprogress', '50%', 'SMC', 'COPY ប្រញាប់ ENGLISH rush'],
            ['3', '1714/26', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],           // no name, no letter: skipped
            ['4', '0900/25', 'Old Person', '', '', '', '', '', '', 'Status Certification', '', '2025-12-20', '', 'Done', '100%', 'TK', ''],
            ['5', '1713/26', 'Again', '', '', '', '', '', '', 'Transcript', '', '', '', '', '', '', ''], // same number twice
        ]);

        $dry = $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => $file, 'dry_run' => true])->assertOk();
        $dry->assertJsonPath('created', 3)->assertJsonPath('ignored_empty', 1)->assertJsonPath('skipped', 1);
        $this->assertSame(0, Letter::count());

        $report = $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => $this->sheet([
            ['1', '1712/26', 'Sok Dara', 'M', '0022909', 'B20', 'Computer Science', '', 'Science', 'Transcript', '', '2026-01-02', '', 'Done', '100%', 'TK', 'KHMER'],
            ['2', '1713/26', 'Chan Nita', 'F', '99999', 'B21', 'Law', '', 'Law', 'Pro. Certificate-BA', '098765432', '2026-01-03', '', 'Inprogress', '50%', 'SMC', 'COPY ប្រញាប់ ENGLISH rush'],
            ['3', '1714/26', '', '', '', '', '', '', '', '', '', '', '', '', '', '', ''],
            ['4', '0900/25', 'Old Person', '', '', '', '', '', '', 'Status Certification', '', '2025-12-20', '', 'Done', '100%', 'TK', ''],
        ])])->assertOk();

        $report->assertJsonPath('created', 3)->assertJsonPath('records_matched', 1)->assertJsonPath('records_unmatched', 1);
        $this->assertSame(3, Letter::count());

        // The sheet's row was matched to its certificate record by ID; the unmatched one keeps its text.
        $matched = Letter::where('number', 1712)->first();
        $this->assertSame($this->record->id, $matched->certificate_record_id);
        $this->assertNull($matched->student_id);
        $this->assertSame('done', $matched->status);
        $this->assertSame('khmer', $matched->language);
        $this->assertSame('Dara', $matched->snap_en_given_name); // a matched record fills what the sheet left blank

        $unmatched = Letter::where('number', 1713)->first();
        $this->assertNull($unmatched->certificate_record_id);
        $this->assertSame('Chan Nita', $unmatched->recipient);
        $this->assertSame('99999', $unmatched->snap_student_code);
        $this->assertSame('in_progress', $unmatched->status);
        $this->assertSame('copy', $unmatched->letter_type);
        $this->assertSame('pro_certificate_ba', $unmatched->copy_of_type);
        $this->assertTrue($unmatched->urgent);
        $this->assertSame('english', $unmatched->language);
        $this->assertSame('rush', $unmatched->note);
        $this->assertSame('SMC', $unmatched->campus->code);

        // Each year's counter continues after its highest imported number.
        $this->assertSame(1713, LetterCounter::whereKey(2026)->value('last_number'));
        $this->assertSame(900, LetterCounter::whereKey(2025)->value('last_number'));
        $this->assertSame(1714, $this->take()['number']);

        // Old letters sit in the month of their issue date, so the monthly export finds them.
        $this->actingAs($this->admin)->getJson('/api/letters?month=2025-12')->assertJsonCount(1, 'data');
    }

    public function test_import_finds_the_record_of_an_id_without_its_zeros_and_keeps_the_text(): void
    {
        $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => $this->sheet([
            ['1', '1712/26', 'Sok Dara', 'M', '22909', 'B20', 'Computer Science', '', 'Science', 'Transcript', '', '2026-01-02', '', 'Done', '100%', 'TK', 'KHMER'],
        ])])->assertOk()->assertJsonPath('records_matched', 1);

        $letter = Letter::where('number', 1712)->sole();
        $this->assertSame([$this->record->id, '22909'], [$letter->certificate_record_id, $letter->snap_student_code]);
    }

    public function test_import_unknown_letter_types_are_reported_or_created(): void
    {
        $row = ['1', '0005/26', 'Some One', '', '', '', '', '', '', 'Recommendation', '', '2026-01-02', '', 'Done', '', 'TK', ''];

        $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => $this->sheet([$row])])
            ->assertOk()->assertJsonPath('created', 0)->assertJsonPath('skipped', 1);

        $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => $this->sheet([$row]), 'create_missing_types' => true])
            ->assertOk()->assertJsonPath('created', 1)->assertJsonPath('created_types.0', 'Recommendation');
        $this->assertSame('recommendation', Letter::first()->letter_type);
    }

    public function test_import_rejects_a_file_without_the_sheets_columns(): void
    {
        $file = UploadedFile::fake()->createWithContent('x.csv', "foo,bar\n1,2\n");

        $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => $file])->assertUnprocessable()->assertJsonPath('fatal', fn ($m) => str_contains($m, 'Number'));
    }

    public function test_an_exported_month_can_be_imported_back(): void
    {
        $this->take(['letter_type' => 'copy', 'copy_of_type' => 'transcript', 'urgent' => true, 'language' => 'english']);
        $response = $this->actingAs($this->admin)->get('/api/letters/export?month=2026-01')->assertOk();
        $content = file_get_contents($response->baseResponse->getFile()->getPathname());
        $path = tempnam(sys_get_temp_dir(), 'rt').'.xlsx';
        file_put_contents($path, $content);

        Letter::query()->delete(); // test only: simulates a fresh database
        $this->actingAs($this->admin)->postJson('/api/letters/import', ['file' => new UploadedFile($path, 'back.xlsx', null, null, true)])
            ->assertOk()->assertJsonPath('created', 1);

        $letter = Letter::first();
        $this->assertSame(['copy', 'transcript', true, 'english', $this->record->id], [$letter->letter_type, $letter->copy_of_type, $letter->urgent, $letter->language, $letter->certificate_record_id]);
    }
}
