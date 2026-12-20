<?php

namespace Tests\Feature;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

class AuthAndPermissionTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private function admin(): User
    {
        return User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function staff(): User
    {
        return User::where('email', 'staff@example.com')->firstOrFail();
    }

    public function test_login_succeeds_with_valid_credentials_and_fails_otherwise(): void
    {
        $this->postJson('/login', ['email' => 'admin@example.com', 'password' => 'wrong'])
            ->assertStatus(422)->assertJsonValidationErrors('email');
        $this->assertGuest('web');

        $this->postJson('/login', ['email' => 'admin@example.com', 'password' => 'Admin@12345'])->assertOk();
        $this->assertAuthenticatedAs($this->admin(), 'web');
    }

    public function test_disabled_user_cannot_login(): void
    {
        $this->staff()->update(['is_active' => false]);

        $this->postJson('/login', ['email' => 'staff@example.com', 'password' => 'Staff@12345'])
            ->assertStatus(422);
        $this->assertGuest('web');
    }

    public function test_login_is_rate_limited(): void
    {
        for ($i = 0; $i < 5; $i++) {
            $this->postJson('/login', ['email' => 'admin@example.com', 'password' => 'nope']);
        }
        $this->postJson('/login', ['email' => 'admin@example.com', 'password' => 'Admin@12345'])
            ->assertStatus(429);
    }

    public function test_guest_gets_401_on_protected_api(): void
    {
        $this->getJson('/api/user')->assertUnauthorized();
        $this->getJson('/api/admin/users')->assertUnauthorized();
    }

    public function test_current_user_exposes_permissions(): void
    {
        $this->actingAs($this->staff())->getJson('/api/user')
            ->assertOk()
            ->assertJsonPath('is_super', false)
            ->assertJsonPath('permissions', ['dashboard.view', 'settings.view']);

        $this->actingAs($this->admin())->getJson('/api/user')
            ->assertOk()
            ->assertJsonPath('is_super', true)
            ->assertJsonCount(count(Permission::catalogKeys()), 'permissions');
    }

    public function test_menu_permissions_are_enforced_by_the_api(): void
    {
        $staff = $this->staff();

        $this->actingAs($staff)->getJson('/api/dashboard/summary')->assertOk();
        $this->actingAs($staff)->getJson('/api/admin/users')->assertForbidden();
        $this->actingAs($staff)->getJson('/api/admin/permissions')->assertForbidden();
        $this->actingAs($staff)->postJson('/api/admin/roles', ['name' => 'X'])->assertForbidden();

        // Grant "users.view" only: listing works, creating still does not.
        Role::where('name', 'Staff')->first()->permissions()
            ->attach(Permission::where('key', 'users.view')->value('id'));
        $staff->flushPermissionCache();

        $this->actingAs($staff)->getJson('/api/admin/users')->assertOk();
        $this->actingAs($staff)->postJson('/api/admin/users', [
            'name' => 'New', 'email' => 'new@example.com', 'password' => 'Password123',
        ])->assertForbidden();
    }

    public function test_deactivated_user_is_signed_out_on_next_request(): void
    {
        $staff = $this->staff();
        $this->actingAs($staff)->getJson('/api/user')->assertOk();

        $staff->update(['is_active' => false]);
        $this->actingAs($staff->fresh())->getJson('/api/user')->assertUnauthorized();
    }

    public function test_admin_can_manage_roles_and_users(): void
    {
        $admin = $this->admin();

        $role = $this->actingAs($admin)->postJson('/api/admin/roles', [
            'name' => 'Registrar',
            'permissions' => ['dashboard.view', 'users.view'],
        ])->assertCreated()->json('data');

        $user = $this->actingAs($admin)->postJson('/api/admin/users', [
            'name' => 'Reg One', 'email' => 'reg1@example.com', 'password' => 'Password123', 'role_ids' => [$role['id']],
        ])->assertCreated()->json('data');

        $this->postJson('/logout');
        $this->app['auth']->forgetGuards();

        $this->postJson('/login', ['email' => 'reg1@example.com', 'password' => 'Password123'])->assertOk();
        $this->getJson('/api/user')->assertJsonPath('permissions', ['dashboard.view', 'users.view']);
        $this->getJson('/api/admin/users')->assertOk();
        $this->deleteJson("/api/admin/users/{$user['id']}")->assertForbidden();
    }

    public function test_new_permissions_are_saved_even_before_permissions_sync(): void
    {
        // A deploy added the Contracts menu to config, but `permissions:sync` was not run yet.
        Permission::query()->where('key', 'like', 'contracts.%')->delete();
        $role = Role::where('is_super', false)->firstOrFail();

        $this->actingAs($this->admin())->putJson("/api/admin/roles/{$role->id}", [
            'name' => $role->name,
            'permissions' => ['dashboard.view', 'contracts.view', 'contracts.export'],
        ])->assertOk()->assertJsonPath('data.permissions', ['contracts.export', 'contracts.view', 'dashboard.view']);

        $this->assertEqualsCanonicalizing(['dashboard.view', 'contracts.view', 'contracts.export'], $role->permissions()->pluck('key')->all());
    }

    public function test_privilege_escalation_is_blocked(): void
    {
        $staffRole = Role::where('name', 'Staff')->first();
        $staffRole->permissions()->attach(Permission::whereIn('key', ['users.view', 'users.update', 'roles.view', 'roles.update'])->pluck('id'));
        $staff = $this->staff();
        $adminRole = Role::where('is_super', true)->first();

        // Cannot give themselves the administrator role.
        $this->actingAs($staff)->putJson("/api/admin/users/{$staff->id}", [
            'name' => $staff->name, 'email' => $staff->email, 'role_ids' => [$staffRole->id, $adminRole->id],
        ])->assertStatus(422)->assertJsonValidationErrors('role_ids');

        // Cannot add a permission they do not hold to their own role.
        $this->actingAs($staff)->putJson("/api/admin/roles/{$staffRole->id}", [
            'name' => 'Staff', 'permissions' => ['dashboard.view', 'settings.view', 'users.view', 'users.update', 'roles.view', 'roles.update', 'users.delete'],
        ])->assertStatus(422);

        // Cannot edit an administrator account.
        $this->actingAs($staff)->putJson("/api/admin/users/{$this->admin()->id}", [
            'name' => 'Hacked', 'email' => 'admin@example.com', 'role_ids' => [],
        ])->assertForbidden();
    }

    public function test_last_administrator_cannot_be_removed_or_locked_out(): void
    {
        $admin = $this->admin();

        $this->actingAs($admin)->putJson("/api/admin/users/{$admin->id}", [
            'name' => $admin->name, 'email' => $admin->email, 'is_active' => false, 'role_ids' => [],
        ])->assertStatus(422);

        $adminRole = Role::where('is_super', true)->first();
        $this->actingAs($admin)->deleteJson("/api/admin/roles/{$adminRole->id}")->assertStatus(422);
        $this->actingAs($admin)->deleteJson("/api/admin/users/{$admin->id}")->assertStatus(422);
    }
}
