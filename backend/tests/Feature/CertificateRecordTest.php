<?php

namespace Tests\Feature;

use App\Models\CertificateRecord;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Certificate details typed by hand: standalone from the student list. */
class CertificateRecordTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function payload(array $over = []): array
    {
        return ['student_code' => '0001234', 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'kh_surname' => 'សុខ', 'kh_given_name' => 'តារា', ...$over];
    }

    public function test_a_record_can_be_saved_with_empty_certificate_fields_and_without_any_student(): void
    {
        $this->actingAs($this->admin)->postJson('/api/certificate-records', $this->payload())
            ->assertCreated()->assertJsonPath('data.en_surname', 'Sok')->assertJsonPath('data.batch', null);

        $this->assertSame(1, CertificateRecord::count()); // no student row was needed
    }

    public function test_a_record_needs_an_id_or_a_name(): void
    {
        $this->actingAs($this->admin)->postJson('/api/certificate-records', ['nationality' => 'Khmer'])
            ->assertUnprocessable()->assertJsonValidationErrors('en_surname');
    }

    public function test_invalid_input_is_rejected(): void
    {
        $this->actingAs($this->admin)->postJson('/api/certificate-records', $this->payload(['gender' => 'X', 'date_of_birth' => '2999-01-01']))
            ->assertUnprocessable()->assertJsonValidationErrors(['gender', 'date_of_birth']);
    }

    public function test_update_list_search_and_delete(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/certificate-records', $this->payload())->json('data.id');
        $this->actingAs($this->admin)->postJson('/api/certificate-records', $this->payload(['student_code' => '9', 'en_surname' => 'Chan', 'kh_surname' => 'ចាន់']));

        $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", $this->payload(['academic_year' => '2022-2026']))
            ->assertOk()->assertJsonPath('data.academic_year', '2022-2026');

        $this->actingAs($this->admin)->getJson('/api/certificate-records?search=Chan')->assertOk()->assertJsonCount(1, 'data');
        $this->actingAs($this->admin)->getJson('/api/certificate-records?search='.rawurlencode('សុខ'))->assertOk()->assertJsonCount(1, 'data');

        $this->actingAs($this->admin)->deleteJson("/api/certificate-records/{$id}")->assertNoContent();
        $this->actingAs($this->admin)->getJson("/api/certificate-records/{$id}")->assertNotFound();
    }

    public function test_staff_without_permission_cannot_use_it(): void
    {
        $role = Role::create(['name' => 'Viewer only']);
        $role->permissions()->sync(Permission::where('key', 'certificates.view')->pluck('id'));
        $user = User::create(['name' => 'Viewer', 'email' => 'viewer@example.com', 'password' => 'Secret@12345', 'is_active' => true]);
        $user->roles()->attach($role->id);

        $this->actingAs($user)->getJson('/api/certificate-records')->assertOk();
        $this->actingAs($user)->postJson('/api/certificate-records', $this->payload())->assertForbidden();
    }
}
