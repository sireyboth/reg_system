<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\LetterReissueRequest;
use App\Models\LookupOption;
use App\Models\Permission;
use App\Models\Province;
use App\Models\Role;
use App\Models\User;
use App\Services\Letters\LetterNumbering;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Testing\TestResponse;
use Tests\TestCase;

/**
 * Registrar's rule: Foundation, Pro. Certificate-AA, Pro. Certificate-BA and Original Certificate are issued once per
 * certificate record. In progress, Done and Replaced count; Cancelled does not. A second one is only a reissue, which
 * needs the letters.reissue_one_time permission and a reason.
 */
class OneTimeDocumentsTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $tk;

    private CertificateRecord $record;

    protected function setUp(): void
    {
        parent::setUp();
        $this->allowEveryDocument();
        Carbon::setTestNow(Carbon::parse('2026-03-12 10:00:00', 'Asia/Phnom_Penh'));

        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->tk = Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork']);
        $this->record = $this->makeRecord('0022909');
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    private function makeRecord(string $code): CertificateRecord
    {
        return CertificateRecord::create([
            'student_code' => $code, 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា',
            'gender' => 'M', 'date_of_birth' => '2000-01-02', 'nationality' => 'Khmer',
            'place_of_birth_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'),
            'current_address_province_id' => Province::where('code', 'KANDAL')->value('id'),
            'batch' => 'B20', 'major' => 'Computer Science', 'degree' => 'Bachelor', 'academic_year' => '2020-2024',
        ]);
    }

    /** A letters worker: may take numbers, optionally with the reissue permission. */
    private function worker(bool $canReissue): User
    {
        $keys = ['letters.view', 'letters.create', 'letters.update', ...($canReissue ? ['letters.reissue_one_time'] : [])];
        $role = Role::create(['name' => $canReissue ? 'Reissuer' : 'Letters staff']);
        $role->permissions()->sync(Permission::whereIn('key', $keys)->pluck('id'));
        $user = User::create(['name' => $role->name, 'email' => str($role->name)->slug().'@example.com', 'password' => 'Secret@12345', 'is_active' => true]);
        $user->roles()->attach($role->id);

        return $user;
    }

    private function attempt(array $overrides = [], ?User $as = null): TestResponse
    {
        return $this->actingAs($as ?? $this->admin)->postJson('/api/letters', [
            'letter_type' => 'foundation', 'certificate_record_id' => $this->record->id, 'campus_id' => $this->tk->id,
            'signer_position' => 'president', 'signer_name' => 'Test President', ...$overrides,
        ]);
    }

    private function take(array $overrides = [], ?User $as = null): array
    {
        return $this->attempt($overrides, $as)->assertCreated()->json('data');
    }

    private function done(array $letter): void
    {
        $this->actingAs($this->admin)->putJson("/api/letters/{$letter['id']}/status", ['status' => 'done'])->assertOk();
    }

    public function test_the_one_time_flag_is_stored_on_the_letter_type(): void
    {
        $flagged = LookupOption::where('type', 'letter_type')->where('is_one_time', true)->orderBy('code')->pluck('code')->all();
        $this->assertSame(['foundation', 'original_certificate', 'pro_certificate_aa', 'pro_certificate_ba'], $flagged);

        $types = collect($this->actingAs($this->admin)->getJson('/api/lookups')->assertOk()->json('options.letter_type'));
        $this->assertTrue($types->firstWhere('code', 'foundation')['is_one_time']);
        $this->assertFalse($types->firstWhere('code', 'transcript')['is_one_time']);
    }

    public function test_the_first_issue_is_allowed_and_a_second_is_blocked_with_the_existing_number(): void
    {
        $first = $this->take();

        $this->attempt()->assertUnprocessable()
            ->assertJsonPath('code', 'one_time_exists')
            ->assertJsonPath('existing.reference', $first['reference'])
            ->assertJsonPath('existing.status', 'in_progress')
            ->assertJsonPath('message', "Foundation already issued: Nº {$first['reference']} on 12 Mar 2026 (In progress). A student can have only one. A lost or wrong document is reissued with approval.");

        // The refused attempt burned no number.
        $this->assertSame(1, Letter::count());
        $this->assertSame(1, app(LetterNumbering::class)->last(2026));
    }

    public function test_in_progress_and_done_block_but_cancelled_does_not(): void
    {
        $first = $this->take();
        $this->attempt()->assertUnprocessable(); // In progress blocks: two workers cannot both take one

        $this->actingAs($this->admin)->postJson("/api/letters/{$first['id']}/cancel", ['reason' => 'Wrong student'])->assertOk();
        $second = $this->take(); // Cancelled does not count

        $this->done($second);
        $this->attempt()->assertUnprocessable();
    }

    public function test_aa_does_not_block_ba_and_each_counts_separately(): void
    {
        $this->take(['letter_type' => 'pro_certificate_aa']);
        $this->take(['letter_type' => 'pro_certificate_ba']);
        $this->attempt(['letter_type' => 'pro_certificate_aa'])->assertUnprocessable();
        $this->attempt(['letter_type' => 'pro_certificate_ba'])->assertUnprocessable();
        // Not one-time: as many as needed.
        $this->take(['letter_type' => 'transcript']);
        $this->take(['letter_type' => 'transcript']);
    }

    public function test_reissue_with_the_permission_takes_a_new_number_and_marks_the_old_one_replaced(): void
    {
        $old = $this->take();
        $this->done($old);
        $reissuer = $this->worker(true);

        // The permission alone is not enough: without a reason it is the normal block.
        $this->attempt([], $reissuer)->assertUnprocessable()->assertJsonPath('code', 'one_time_exists');

        $new = $this->attempt(['reissue_reason' => 'lost', 'reissue_note' => 'Lost by the student'], $reissuer)->assertCreated()->json('data');

        $this->assertSame(2, $new['number']);
        $this->assertSame($old['reference'], $new['replaces']['reference']);
        $this->assertSame('replaced', Letter::find($old['id'])->status);
        $this->assertSame($new['id'], Letter::find($new['id'])->replaces->replacedBy->id);
        $request = LetterReissueRequest::where('letter_id', $old['id'])->firstOrFail();
        $this->assertSame(['approved', 'lost', 'Lost by the student', $reissuer->id, $new['id']], [$request->status, $request->reason, $request->note, $request->decided_by, $request->new_letter_id]);
    }

    public function test_reissue_without_the_permission_is_forbidden_and_takes_no_number(): void
    {
        $old = $this->take();
        $this->done($old);

        $this->attempt(['reissue_reason' => 'lost'], $this->worker(false))->assertForbidden();

        $this->assertSame('done', Letter::find($old['id'])->status);
        $this->assertSame(1, Letter::count());
        $this->assertSame(1, app(LetterNumbering::class)->last(2026));
    }

    public function test_a_replaced_letter_still_counts_when_its_replacement_is_cancelled(): void
    {
        $old = $this->take();
        $this->done($old);
        $new = $this->take(['reissue_reason' => 'mistake']);
        $this->actingAs($this->admin)->postJson("/api/letters/{$new['id']}/cancel", ['reason' => 'Typo again'])->assertOk();

        // The Replaced letter was issued: a plain second Foundation is still refused, a reissue links to it again.
        $this->attempt()->assertUnprocessable()->assertJsonPath('existing.reference', $old['reference']);
        $again = $this->take(['reissue_reason' => 'mistake']);
        $this->assertSame($old['reference'], $again['replaces']['reference']);
    }

    public function test_a_reissue_is_refused_for_a_letter_still_in_progress_or_when_nothing_was_issued(): void
    {
        $this->attempt(['reissue_reason' => 'lost'])->assertUnprocessable()->assertJsonValidationErrors('reissue_reason'); // nothing to reissue
        $this->take();
        $this->attempt(['reissue_reason' => 'lost'])->assertUnprocessable()->assertJsonValidationErrors('reissue_reason'); // In progress: cancel it instead
        $this->attempt(['reissue_reason' => 'nonsense'])->assertUnprocessable()->assertJsonValidationErrors('reissue_reason');
        $this->assertSame(1, Letter::count());
    }

    public function test_certificate_records_carry_their_issued_one_time_documents_and_can_be_filtered(): void
    {
        $other = $this->makeRecord('0033333');
        $old = $this->take();
        $this->done($old);
        $new = $this->take(['reissue_reason' => 'lost']);
        $this->take(['letter_type' => 'pro_certificate_ba']);
        $cancelled = $this->take(['letter_type' => 'original_certificate']);
        $this->actingAs($this->admin)->postJson("/api/letters/{$cancelled['id']}/cancel", ['reason' => 'x'])->assertOk();

        $detail = collect($this->actingAs($this->admin)->getJson("/api/certificate-records/{$this->record->id}")->assertOk()->json('data.issued_one_time'))->keyBy('type');
        $this->assertSame(['foundation', 'pro_certificate_aa', 'pro_certificate_ba', 'original_certificate'], $detail->keys()->all());
        $this->assertSame([true, 'FND', $new['reference'], 'in_progress'], [$detail['foundation']['issued'], $detail['foundation']['short'], $detail['foundation']['letter']['reference'], $detail['foundation']['letter']['status']]);
        $this->assertSame([[$old['reference'], 'replaced', null], [$new['reference'], 'in_progress', $old['reference']]],
            collect($detail['foundation']['chain'])->map(fn ($l) => [$l['reference'], $l['status'], $l['replaces']])->all());
        $this->assertTrue($detail['pro_certificate_ba']['issued']);
        $this->assertFalse($detail['pro_certificate_aa']['issued']);
        $this->assertFalse($detail['original_certificate']['issued']); // Cancelled is not issued

        $list = $this->actingAs($this->admin)->getJson('/api/certificate-records')->assertOk();
        $row = collect($list->json('data'))->firstWhere('id', $this->record->id);
        $this->assertTrue(collect($row['issued_one_time'])->firstWhere('type', 'foundation')['issued']);

        $ids = fn (string $f) => collect($this->actingAs($this->admin)->getJson("/api/certificate-records?one_time={$f}")->assertOk()->json('data'))->pluck('id')->all();
        $this->assertSame([$this->record->id], $ids('any'));
        $this->assertSame([$this->record->id], $ids('pro_certificate_ba'));
        $this->assertSame([], $ids('pro_certificate_aa'));
        $this->assertSame([], $ids('original_certificate'));
        $this->assertNotContains($other->id, $ids('foundation'));
        $this->actingAs($this->admin)->getJson('/api/certificate-records?one_time=transcript')->assertUnprocessable();
    }

    public function test_unlinked_one_time_letters_are_counted_and_can_be_linked_to_a_record(): void
    {
        // As imported from the old sheet: a Done Foundation with no certificate record.
        $imported = Letter::create(['year' => 2026, 'number' => 50, 'letter_type' => 'foundation', 'status' => 'done', 'recipient' => 'Sok Dara', 'campus_id' => $this->tk->id, 'issue_date' => '2026-02-01']);
        Letter::create(['year' => 2026, 'number' => 51, 'letter_type' => 'transcript', 'status' => 'done', 'recipient' => 'Sok Dara', 'campus_id' => $this->tk->id]);
        app(LetterNumbering::class)->raiseTo(2026, 51);

        $page = $this->actingAs($this->admin)->getJson('/api/letters?unlinked_one_time=1')->assertOk();
        $this->assertSame(1, $page->json('unlinked_one_time'));
        $this->assertSame([$imported->id], collect($page->json('data'))->pluck('id')->all());

        // A worker without letters.update cannot link.
        $viewer = $this->worker(false);
        $viewer->roles()->first()->permissions()->detach(Permission::where('key', 'letters.update')->value('id'));
        $viewer->flushPermissionCache();
        $this->actingAs($viewer)->putJson("/api/letters/{$imported->id}/certificate-record", ['certificate_record_id' => $this->record->id])->assertForbidden();

        $this->actingAs($this->admin)->putJson("/api/letters/{$imported->id}/certificate-record", ['certificate_record_id' => $this->record->id])
            ->assertOk()->assertJsonPath('data.certificate_record_id', $this->record->id);
        $this->assertSame('Sok Dara', $imported->fresh()->recipient); // the printed snapshot is untouched
        $this->assertSame(0, $this->actingAs($this->admin)->getJson('/api/letters')->json('unlinked_one_time'));

        // Now linked, it counts: a new Foundation is refused, and it cannot be linked again.
        $this->attempt()->assertUnprocessable()->assertJsonPath('existing.reference', '0050/26');
        $this->actingAs($this->admin)->putJson("/api/letters/{$imported->id}/certificate-record", ['certificate_record_id' => $this->record->id])->assertUnprocessable();
    }

    public function test_linking_never_gives_a_record_a_second_one_time_document(): void
    {
        $this->take(); // the record already has a Foundation
        $imported = Letter::create(['year' => 2026, 'number' => 60, 'letter_type' => 'foundation', 'status' => 'done', 'recipient' => 'Sok Dara', 'campus_id' => $this->tk->id]);
        $cancelled = Letter::create(['year' => 2026, 'number' => 61, 'letter_type' => 'foundation', 'status' => 'cancelled', 'recipient' => 'Sok Dara', 'campus_id' => $this->tk->id]);

        $this->actingAs($this->admin)->putJson("/api/letters/{$imported->id}/certificate-record", ['certificate_record_id' => $this->record->id])
            ->assertUnprocessable()->assertJsonValidationErrors('certificate_record_id');
        $this->assertNull($imported->fresh()->certificate_record_id);

        // A Cancelled one does not count, so it may be linked for the record's history.
        $this->actingAs($this->admin)->putJson("/api/letters/{$cancelled->id}/certificate-record", ['certificate_record_id' => $this->record->id])->assertOk();
    }
}
