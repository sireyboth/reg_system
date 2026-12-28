<?php

namespace App\Models;

use App\Models\Awp\AwpFocal;
use App\Models\Concerns\RecordsActivity;
use Database\Factories\UserFactory;
use Illuminate\Database\Eloquent\Factories\HasFactory;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Foundation\Auth\User as Authenticatable;
use Illuminate\Notifications\Notifiable;
use Laravel\Sanctum\HasApiTokens;

class User extends Authenticatable
{
    /** @use HasFactory<UserFactory> */
    use HasApiTokens, HasFactory, Notifiable, RecordsActivity;

    /**
     * The attributes that are mass assignable.
     *
     * @var list<string>
     */
    protected $fillable = [
        'name',
        'email',
        'password',
        'is_active',
        'must_change_password',
    ];

    /**
     * The attributes that should be hidden for serialization.
     *
     * @var list<string>
     */
    protected $hidden = [
        'password',
        'remember_token',
    ];

    protected static function booted(): void
    {
        // causer_id becomes null when the user row is deleted (nullOnDelete). Keep the name on
        // every line they wrote first, so the audit log still says who made each change.
        static::deleting(function (User $user) {
            ActivityLog::where('causer_id', $user->id)->update(['causer_name' => $user->name]);
        });
    }

    /** Signing in and the remember-me token change on their own; sign-ins are logged separately. */
    protected function activityIgnoredColumns(): array
    {
        return ['last_login_at', 'remember_token', 'email_verified_at', 'failed_sign_ins'];
    }

    /** The work plan units this account may edit: the one it belongs to, and any it is focal person of. */
    public function awpUnits(): array
    {
        return AwpFocal::query()->where('user_id', $this->id)->pluck('unit')
            ->push($this->awp_unit)->filter()->map(fn ($unit) => (int) $unit)->unique()->sort()->values()->all();
    }

    /** Per-request cache of the user's permission keys. */
    private ?array $permissionKeyCache = null;

    /** Per-request cache of campusIds(); false = not loaded yet. */
    private array|null|false $campusIdCache = false;

    /**
     * Get the attributes that should be cast.
     *
     * @return array<string, string>
     */
    protected function casts(): array
    {
        return [
            'email_verified_at' => 'datetime',
            'last_login_at' => 'datetime',
            'password' => 'hashed',
            'is_active' => 'boolean',
            'must_change_password' => 'boolean',
            'failed_sign_ins' => 'integer',
            'locked_at' => 'datetime',
        ];
    }

    public function roles(): BelongsToMany
    {
        return $this->belongsToMany(Role::class);
    }

    public function campuses(): BelongsToMany
    {
        return $this->belongsToMany(Campus::class);
    }

    /** Campuses this user is limited to, or null when none are ticked (= every campus). */
    public function campusIds(): ?array
    {
        if ($this->campusIdCache === false) {
            $ids = $this->campuses()->pluck('campuses.id')->map(fn ($id) => (int) $id)->all();
            $this->campusIdCache = $ids === [] ? null : $ids;
        }

        return $this->campusIdCache;
    }

    public function canAccessCampus(?int $campusId): bool
    {
        $ids = $this->campusIds();

        return $ids === null || ($campusId !== null && in_array($campusId, $ids, true));
    }

    public function isSuperAdmin(): bool
    {
        return $this->roles->contains(fn (Role $role) => $role->is_super);
    }

    /** Permission keys granted through the user's roles. A super admin has every key in the catalog. */
    public function permissionKeys(): array
    {
        if ($this->permissionKeyCache !== null) {
            return $this->permissionKeyCache;
        }

        $this->loadMissing('roles.permissions');

        $keys = $this->isSuperAdmin()
            ? Permission::catalogKeys()
            : $this->roles->flatMap(fn (Role $role) => $role->permissions->pluck('key'))->unique()->values()->all();

        sort($keys);

        return $this->permissionKeyCache = $keys;
    }

    public function hasPermission(string $key): bool
    {
        return in_array($key, $this->permissionKeys(), true);
    }

    public function flushPermissionCache(): void
    {
        $this->permissionKeyCache = null;
        $this->campusIdCache = false;
        $this->unsetRelation('roles');
        $this->unsetRelation('campuses');
    }
}
