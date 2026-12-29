<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /** Written in the source code, so anyone may know them. `security:check` warns while an account uses one. */
    public const LOCAL_PASSWORDS = ['Admin@12345', 'Staff@12345'];

    /**
     * Seeds the permission catalog, two roles and two accounts.
     * The passwords come from SEED_ADMIN_PASSWORD / SEED_STAFF_PASSWORD (defaults are for local
     * development only: in production an account without its own password is not made, see `admin:create`).
     */
    public function run(): void
    {
        Permission::syncCatalog();

        $admin = Role::query()->firstOrCreate(
            ['name' => 'Administrator'],
            ['description' => 'Full access to every menu.'],
        );
        $admin->forceFill(['is_super' => true])->save();

        $staff = Role::query()->firstOrCreate(
            ['name' => 'Staff'],
            ['description' => 'Dashboard and personal settings only.'],
        );
        if ($staff->wasRecentlyCreated) {
            $staff->permissions()->sync(Permission::whereIn('key', ['dashboard.view', 'settings.view'])->pluck('id'));
        }

        LecturerAccounts::role();

        $this->account('admin@example.com', 'System Administrator', 'SEED_ADMIN_PASSWORD', self::LOCAL_PASSWORDS[0], $admin);
        $this->account('staff@example.com', 'Staff Member', 'SEED_STAFF_PASSWORD', self::LOCAL_PASSWORDS[1], $staff);

        // Fake students are not added automatically (they would mix with real imported data).
        // For a demo database run: php artisan db:seed --class=DemoStudentSeeder
        $this->call(AcademicSetupSeeder::class);
    }

    private function account(string $email, string $name, string $passwordKey, string $localPassword, Role $role): void
    {
        $password = env($passwordKey) ?: (app()->isProduction() ? null : $localPassword);
        $user = User::query()->where('email', $email)->first();
        if (! $user && ! $password) {
            $this->command?->warn("{$email} was not made: set {$passwordKey}, or run php artisan admin:create.");

            return;
        }

        $user ??= User::query()->create(['email' => $email, 'name' => $name, 'password' => $password, 'is_active' => true]);
        $user->roles()->syncWithoutDetaching([$role->id]);
    }
}
