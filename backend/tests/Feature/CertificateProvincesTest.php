<?php

namespace Tests\Feature;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\Province;
use App\Models\User;
use App\Services\Certificates\ProvinceMatcher;
use App\Services\Letters\LetterSnapshot;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class CertificateProvincesTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function id(string $code): int
    {
        return Province::where('code', $code)->value('id');
    }

    private function details(array $over = []): array
    {
        return [
            'student_code' => '0001234', 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា',
            'gender' => 'M', 'date_of_birth' => '2000-01-02', 'nationality' => 'Khmer', 'batch' => 'B20', 'major' => 'Computer Science',
            'degree' => 'Bachelor', 'academic_year' => '2020-2024',
            'place_of_birth_province_id' => $this->id('SIEM_REAP'), 'current_address_province_id' => $this->id('PHNOM_PENH'),
            ...$over,
        ];
    }

    private function save(array $payload, ?int $id = null)
    {
        return $id
            ? $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", $payload)
            : $this->actingAs($this->admin)->postJson('/api/certificate-records', $payload);
    }

    public function test_the_25_provinces_are_seeded_with_phnom_penh_first(): void
    {
        $this->assertSame(25, Province::count());
        $this->assertSame('Phnom Penh', Province::ordered()->first()->name_en);
        $this->assertSame('Banteay Meanchey', Province::ordered()->skip(1)->first()->name_en);
        $this->assertSame('Tbong Khmum', Province::ordered()->get()->last()->name_en);
    }

    public function test_the_display_rule_for_a_capital_and_a_province(): void
    {
        $pp = Province::where('code', 'PHNOM_PENH')->first();
        $this->assertSame('Phnom Penh', $pp->display_en);
        $this->assertSame('រាជធានីភ្នំពេញ', $pp->display_kh);

        $kandal = Province::where('code', 'KANDAL')->first();
        $this->assertSame('Kandal Province', $kandal->display_en);
        $this->assertSame('ខេត្តកណ្ដាល', $kandal->display_kh);
    }

    public function test_other_prints_the_typed_text_unchanged(): void
    {
        $r = $this->save($this->details(['place_of_birth_province_id' => null, 'place_of_birth_other_en' => 'Bangkok, Thailand', 'place_of_birth_other_kh' => 'បាងកក']))
            ->assertCreated();

        $r->assertJsonPath('data.place_of_birth_en', 'Bangkok, Thailand')->assertJsonPath('data.place_of_birth_kh', 'បាងកក');
        $this->assertNotContains('place_of_birth', $r->json('data.missing'));
    }

    public function test_other_with_an_empty_text_counts_as_missing_and_one_text_alone_is_refused(): void
    {
        $r = $this->save($this->details(['place_of_birth_province_id' => null]))->assertCreated();
        $this->assertContains('place_of_birth', $r->json('data.missing'));

        $this->save($this->details(['student_code' => '0009', 'place_of_birth_province_id' => null, 'place_of_birth_other_en' => 'Bangkok']))
            ->assertUnprocessable()->assertJsonValidationErrors('place_of_birth_other_kh');
    }

    public function test_choosing_a_province_drops_old_other_text(): void
    {
        $id = $this->save($this->details(['place_of_birth_province_id' => null, 'place_of_birth_other_en' => 'Bangkok', 'place_of_birth_other_kh' => 'បាងកក']))->json('data.id');
        $this->save($this->details(['place_of_birth_other_en' => 'Bangkok', 'place_of_birth_other_kh' => 'បាងកក']), $id)->assertOk()
            ->assertJsonPath('data.place_of_birth_en', 'Siem Reap Province')->assertJsonPath('data.place_of_birth_other_en', null);
    }

    public function test_the_counter_counts_both_dropdowns(): void
    {
        $this->save($this->details())->assertJsonPath('data.missing', []);

        $r = $this->save($this->details(['student_code' => '0002', 'place_of_birth_province_id' => null, 'current_address_province_id' => null]))->assertCreated();
        $this->assertEqualsCanonicalizing(['place_of_birth', 'current_address'], $r->json('data.missing'));
        $this->assertCount(14, CertificateRecord::REQUIRED);
    }

    public function test_the_lookups_list_every_province_with_its_display_text(): void
    {
        $rows = collect($this->actingAs($this->admin)->getJson('/api/lookups')->assertOk()->json('provinces'));
        $this->assertCount(25, $rows);
        $siem = $rows->firstWhere('code', 'SIEM_REAP');
        $this->assertSame('Siem Reap Province', $siem['display_en']);
        $this->assertSame('ខេត្តសៀមរាប', $siem['display_kh']);
    }

    public function test_setup_search_finds_a_province_by_english_or_khmer(): void
    {
        $find = fn (string $q) => collect($this->actingAs($this->admin)->getJson('/api/setup/provinces?search='.urlencode($q))->assertOk()->json('data'))->pluck('code')->all();

        $this->assertSame(['SIEM_REAP'], $find('Siem'));
        $this->assertSame(['SIEM_REAP'], $find('សៀមរាប'));
    }

    public function test_provinces_are_edited_in_academic_setup_and_kind_is_required(): void
    {
        $this->actingAs($this->admin)->postJson('/api/setup/provinces', ['name_en' => 'Test', 'name_kh' => 'តេស្ត'])->assertUnprocessable()->assertJsonValidationErrors('kind');
        $this->actingAs($this->admin)->postJson('/api/setup/provinces', ['name_en' => 'Test', 'name_kh' => 'តេស្ត', 'kind' => 'province'])->assertCreated();
    }

    public function test_a_province_in_use_cannot_be_deleted(): void
    {
        $this->save($this->details())->assertCreated();
        $this->actingAs($this->admin)->deleteJson('/api/setup/provinces/'.$this->id('SIEM_REAP'))->assertUnprocessable();
    }

    public function test_the_migration_matcher_links_known_places_and_leaves_the_rest(): void
    {
        $make = fn (string $code, ?string $en, ?string $kh = null) => CertificateRecord::create([
            'student_code' => $code, 'place_of_birth_en' => $en, 'place_of_birth_kh' => $kh, 'current_address_en' => $en,
        ]);
        $a = $make('A', 'Siem Reap');
        $b = $make('B', null, 'ខេត្តសៀមរាប');
        $c = $make('C', 'Phnom Penh City');
        $d = $make('D', 'Bangkok');
        $e = $make('E', 'KANDAL province', null);
        $f = $make('F', null, 'កណ្តាល'); // the other spelling of the Khmer "ta"

        (new ProvinceMatcher)->linkRecords();

        $this->assertSame($this->id('SIEM_REAP'), $a->fresh()->place_of_birth_province_id);
        $this->assertSame($this->id('SIEM_REAP'), $b->fresh()->place_of_birth_province_id);
        $this->assertSame($this->id('PHNOM_PENH'), $c->fresh()->place_of_birth_province_id);
        $this->assertSame($this->id('KANDAL'), $e->fresh()->place_of_birth_province_id);
        $this->assertSame($this->id('KANDAL'), $f->fresh()->place_of_birth_province_id);
        $this->assertNull($d->fresh()->place_of_birth_province_id);

        // Bangkok stays unset and the page shows the old text, so staff can pick a province or Other.
        $show = $this->actingAs($this->admin)->getJson("/api/certificate-records/{$d->id}")->assertOk();
        $show->assertJsonPath('data.place_of_birth_was', 'Bangkok')->assertJsonPath('data.place_of_birth_en', null);
        $this->assertContains('place_of_birth', $show->json('data.missing'));
        // A matched record shows no "Was".
        $this->actingAs($this->admin)->getJson("/api/certificate-records/{$a->id}")->assertJsonPath('data.place_of_birth_was', null);
    }

    public function test_the_letter_snapshot_keeps_the_printed_text_after_a_province_is_renamed(): void
    {
        $record = CertificateRecord::find($this->save($this->details())->json('data.id'));
        $values = app(LetterSnapshot::class)->values($record);
        $columns = app(LetterSnapshot::class)->columns($values);

        $this->assertSame('Siem Reap Province', $columns['snap_place_of_birth_en']);
        $this->assertSame('ខេត្តសៀមរាប', $columns['snap_place_of_birth_kh']);
        $this->assertSame('Phnom Penh', $columns['snap_current_address_en']);
        $this->assertSame('រាជធានីភ្នំពេញ', $columns['snap_current_address_kh']);

        // Stored on a letter, then the province is renamed.
        $letter = new Letter;
        $letter->forceFill($columns);
        Province::where('code', 'SIEM_REAP')->update(['name_en' => 'Siemreap', 'name_kh' => 'សៀមរាបថ្មី']);

        $this->assertSame('Siem Reap Province', $letter->person()['place_of_birth_en']);
        $this->assertSame('Siemreap Province', $record->fresh()->placeOfBirth()['en']);
    }
}

