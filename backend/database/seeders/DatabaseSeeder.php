<?php

namespace Database\Seeders;

use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Illuminate\Database\Console\Seeds\WithoutModelEvents;
use Illuminate\Database\Seeder;

class DatabaseSeeder extends Seeder
{
    use WithoutModelEvents;

    /**
     * Seeds the permission catalog, two roles and two accounts.
     * The passwords come from SEED_ADMIN_PASSWORD / SEED_STAFF_PASSWORD (defaults are for local
     * development only: change them immediately on any shared or production database).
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

        // Lecturers: their own classes' attendance only (the user is linked to a lecturer in Attendance > Settings).
        $lecturer = Role::query()->firstOrCreate(
            ['name' => 'Lecturer'],
            ['description' => 'Takes attendance for their own classes: shows the QR code and corrects marks.'],
        );
        if ($lecturer->wasRecentlyCreated) {
            $lecturer->permissions()->sync(Permission::whereIn('key', ['dashboard.view', 'settings.view', 'attendance.view', 'attendance.update'])->pluck('id'));
        }

        $adminUser = User::query()->firstOrCreate(
            ['email' => 'admin@example.com'],
            ['name' => 'System Administrator', 'password' => env('SEED_ADMIN_PASSWORD', 'Admin@12345'), 'is_active' => true],
        );
        $adminUser->roles()->syncWithoutDetaching([$admin->id]);

        $staffUser = User::query()->firstOrCreate(
            ['email' => 'staff@example.com'],
            ['name' => 'Staff Member', 'password' => env('SEED_STAFF_PASSWORD', 'Staff@12345'), 'is_active' => true],
        );
        $staffUser->roles()->syncWithoutDetaching([$staff->id]);

        // Fake students are not added automatically (they would mix with real imported data).
        // For a demo database run: php artisan db:seed --class=DemoStudentSeeder
        $this->call(AcademicSetupSeeder::class);
    }
}
