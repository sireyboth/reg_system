<?php

namespace App\Support;

use App\Models\Role;
use App\Models\User;
use Illuminate\Support\Collection;
use Illuminate\Validation\ValidationException;

/**
 * Rules that stop someone with admin-screen access from giving themselves (or anyone) more power
 * than they have, and from locking every administrator out of the system.
 */
class AccessControl
{
    /** A non-super user may only grant permissions they hold themselves. */
    public static function assertCanGrantPermissions(User $actor, array $permissionKeys, string $field = 'permissions'): void
    {
        if ($actor->isSuperAdmin()) {
            return;
        }

        $extra = array_diff($permissionKeys, $actor->permissionKeys());
        if ($extra !== []) {
            throw ValidationException::withMessages([
                $field => ['You cannot grant permissions you do not have yourself: '.implode(', ', $extra).'.'],
            ]);
        }
    }

    /** A non-super user may only assign roles whose permissions they hold, and never a super role. */
    public static function assertCanAssignRoles(User $actor, Collection $roles): void
    {
        if ($actor->isSuperAdmin()) {
            return;
        }

        if ($roles->contains(fn (Role $role) => $role->is_super)) {
            throw ValidationException::withMessages([
                'role_ids' => ['Only a super administrator can assign the administrator role.'],
            ]);
        }

        $keys = $roles->flatMap(fn (Role $role) => $role->permissions->pluck('key'))->unique()->all();
        static::assertCanGrantPermissions($actor, $keys, 'role_ids');
    }

    /** Only a super admin may change or delete another super admin. */
    public static function assertCanManageUser(User $actor, User $target): void
    {
        if ($target->isSuperAdmin() && ! $actor->isSuperAdmin()) {
            abort(403, 'Only a super administrator can change an administrator account.');
        }
    }

    /**
     * A new password or email lets the actor sign in as that person, so it is refused when the target can do or
     * see more than the actor. Otherwise "edit users" alone would be enough to take over a stronger account.
     */
    public static function assertCanChangeSignIn(User $actor, User $target): void
    {
        if ($actor->isSuperAdmin() || $actor->is($target)) {
            return;
        }

        $morePermissions = array_diff($target->permissionKeys(), $actor->permissionKeys()) !== [];
        if ($morePermissions || ! static::coversCampuses($actor, $target->campusIds() ?? [])) {
            abort(403, 'This person has more access than you. Ask an administrator to change their email or password.');
        }
    }

    /** A user limited to some campuses may only give those campuses, never "every campus" (an empty list). */
    public static function assertCanAssignCampuses(User $actor, array $campusIds): void
    {
        if (! $actor->isSuperAdmin() && ! static::coversCampuses($actor, $campusIds)) {
            throw ValidationException::withMessages(['campus_ids' => ['Choose only campuses you can access yourself.']]);
        }
    }

    /** Whether the actor reaches all of these campuses. An empty list means every campus. */
    private static function coversCampuses(User $actor, array $campusIds): bool
    {
        $own = $actor->campusIds();

        return $own === null || ($campusIds !== [] && array_diff(array_map('intval', $campusIds), $own) === []);
    }

    /** Fails if the change would leave no active super admin. */
    public static function assertNotLastSuperAdmin(User $target, string $field, string $message): void
    {
        if (! $target->isSuperAdmin()) {
            return;
        }

        $others = User::query()
            ->whereKeyNot($target->getKey())
            ->where('is_active', true)
            ->whereHas('roles', fn ($q) => $q->where('is_super', true))
            ->exists();

        if (! $others) {
            throw ValidationException::withMessages([$field => [$message]]);
        }
    }
}
