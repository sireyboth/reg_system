<?php

namespace Tests\Feature;

use App\Models\Campus;
use App\Models\Permission;
use App\Models\Role;
use App\Models\StudentPortalAccount;
use App\Models\User;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Routing\Middleware\ThrottleRequests;
use Illuminate\Support\Str;
use Tests\TestCase;

/** Each test tries one way of breaking in, or of getting more access than was given. */
class SecurityTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    /** @param list<string> $permissions */
    private function user(array $permissions, array $campusIds = []): User
    {
        $role = Role::create(['name' => 'R'.Str::random(8)]);
        $role->permissions()->sync(Permission::whereIn('key', $permissions)->pluck('id'));
        $user = User::create(['name' => 'Someone', 'email' => Str::lower(Str::random(8)).'@example.com', 'password' => 'Password123', 'is_active' => true]);
        $user->roles()->sync([$role->id]);
        $user->campuses()->sync($campusIds);

        return $user->fresh();
    }

    private function form(User $user, array $changes = []): array
    {
        return [
            'name' => $user->name, 'email' => $user->email,
            'role_ids' => $user->roles->pluck('id')->all(), 'campus_ids' => $user->campuses->pluck('id')->all(),
            ...$changes,
        ];
    }

    public function test_password_guessing_from_many_networks_is_stopped(): void
    {
        $this->withoutMiddleware(ThrottleRequests::class);
        $try = fn (int $network, string $password) => $this->withServerVariables(['REMOTE_ADDR' => "10.0.0.{$network}"])
            ->postJson('/login', ['email' => 'admin@example.com', 'password' => $password]);

        for ($i = 1; $i <= 20; $i++) {
            $try($i, 'nope')->assertStatus(422);
        }
        $try(99, DatabaseSeeder::LOCAL_PASSWORDS[0])->assertStatus(429);

        $this->travel(31)->minutes();
        $try(99, DatabaseSeeder::LOCAL_PASSWORDS[0])->assertOk();
    }

    public function test_a_user_editor_cannot_take_over_a_stronger_account(): void
    {
        $editor = $this->user(['users.view', 'users.update']);
        $stronger = $this->user(['users.view', 'users.update', 'students.delete']);
        $equal = $this->user(['users.view']);

        $this->actingAs($editor)->putJson("/api/admin/users/{$stronger->id}", $this->form($stronger, ['password' => 'Taken0ver1']))->assertForbidden();
        $this->actingAs($editor)->putJson("/api/admin/users/{$stronger->id}", $this->form($stronger, ['email' => 'mine@example.com']))->assertForbidden();
        $this->actingAs($editor)->putJson("/api/admin/users/{$stronger->id}", $this->form($stronger, ['name' => 'New Name']))->assertOk();
        $this->actingAs($editor)->putJson("/api/admin/users/{$equal->id}", $this->form($equal, ['password' => 'NewPass123']))->assertOk();
    }

    public function test_a_campus_limited_user_cannot_give_away_other_campuses(): void
    {
        $own = Campus::query()->create(['code' => 'SEC1', 'name_en' => 'Security One']);
        $other = Campus::query()->create(['code' => 'SEC2', 'name_en' => 'Security Two']);
        $editor = $this->user(['users.view', 'users.create', 'users.update'], [$own->id]);
        $save = fn (array $campuses) => $this->actingAs($editor->fresh())->putJson("/api/admin/users/{$editor->id}", $this->form($editor, ['campus_ids' => $campuses]));

        $save([])->assertJsonValidationErrors('campus_ids'); // empty = every campus
        $save([$own->id, $other->id])->assertJsonValidationErrors('campus_ids');
        $save([$own->id])->assertOk();

        $new = ['name' => 'New', 'email' => 'new@example.com', 'password' => 'Password123', 'role_ids' => []];
        $this->actingAs($editor->fresh())->postJson('/api/admin/users', $new)->assertJsonValidationErrors('campus_ids');
        $this->actingAs($editor->fresh())->postJson('/api/admin/users', [...$new, 'campus_ids' => [$own->id]])->assertSuccessful();
    }

    public function test_staff_passwords_need_letters_and_numbers(): void
    {
        $admin = User::where('email', 'admin@example.com')->firstOrFail();
        foreach (['12345678', 'abcdefgh'] as $weak) {
            $this->actingAs($admin)->postJson('/api/admin/users', ['name' => 'N', 'email' => 'n@example.com', 'password' => $weak])
                ->assertJsonValidationErrors('password');
        }
    }

    public function test_a_students_token_does_not_open_staff_routes(): void
    {
        $token = StudentPortalAccount::create(['student_code' => '0099999'])->createToken('digital-docs')->plainTextToken;

        $this->withToken($token)->getJson('/api/user')->assertUnauthorized();
        $this->withToken($token)->getJson('/api/students')->assertUnauthorized();
    }

    public function test_text_typed_by_students_is_never_a_formula_in_excel(): void
    {
        $path = tempnam(sys_get_temp_dir(), 'sec');
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        ExcelSheet::first($writer, 'Requests')->header(['Reason'])->row(['=HYPERLINK("http://evil.example","Open")'])->finish();
        $writer->close();

        $zip = new \ZipArchive;
        $zip->open($path);
        $sheet = $zip->getFromName('xl/worksheets/sheet1.xml');
        $zip->close();
        unlink($path);

        $this->assertStringNotContainsString('<f>', $sheet);
        $this->assertStringContainsString('HYPERLINK', $sheet);
    }

    public function test_every_answer_carries_the_browser_protections(): void
    {
        $this->getJson('/api/health')->assertOk()->assertJsonMissingPath('database')
            ->assertHeader('X-Content-Type-Options', 'nosniff')
            ->assertHeader('X-Frame-Options', 'DENY')
            ->assertHeaderMissing('Strict-Transport-Security');
        $this->getJson('https://localhost/api/user')->assertUnauthorized()->assertHeader('Strict-Transport-Security');
    }

    public function test_production_gets_no_account_with_a_password_from_the_source_code(): void
    {
        User::query()->delete();
        $this->app['env'] = 'production';

        (new DatabaseSeeder)->setContainer($this->app)->run();

        $this->assertSame(0, User::query()->count());
    }

    public function test_security_check_names_accounts_on_a_default_password(): void
    {
        $this->artisan('security:check')->expectsOutputToContain('admin@example.com')->assertExitCode(1);
    }
}
