<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\UserResource;
use App\Models\ActivityLog;
use App\Models\Role;
use App\Models\User;
use App\Support\AccessControl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

/** Routes are guarded by permission:users.* middleware in routes/api.php. */
class UserController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'min:5', 'max:100'],
        ]);

        $users = User::query()
            ->with(['roles', 'campuses'])
            ->when($validated['search'] ?? null, function ($query, string $search) {
                $query->where(fn ($q) => $q->where('name', 'like', "%{$search}%")->orWhere('email', 'like', "%{$search}%"));
            })
            ->orderBy('name')
            ->paginate($validated['per_page'] ?? 10);

        return UserResource::collection($users);
    }

    public function store(Request $request): UserResource
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', 'unique:users,email'],
            'password' => ['required', 'string', Password::defaults()],
            'is_active' => ['sometimes', 'boolean'],
            'role_ids' => ['array'],
            'role_ids.*' => ['integer', 'exists:roles,id'],
            // Campuses the user is limited to. Empty = every campus.
            'campus_ids' => ['array'],
            'campus_ids.*' => ['integer', 'distinct', 'exists:campuses,id'],
        ]);

        $roles = Role::with('permissions')->findMany($data['role_ids'] ?? []);
        AccessControl::assertCanAssignRoles($request->user(), $roles);
        AccessControl::assertCanAssignCampuses($request->user(), $data['campus_ids'] ?? []);

        $user = DB::transaction(function () use ($data, $roles) {
            $user = User::create([
                'name' => $data['name'],
                'email' => $data['email'],
                'password' => $data['password'],
                'is_active' => $data['is_active'] ?? true,
            ]);
            $user->roles()->sync($roles->pluck('id'));
            $user->campuses()->sync($data['campus_ids'] ?? []);
            $this->logAccessChange($user, ['roles' => [], 'campuses' => []]);

            return $user;
        });

        return new UserResource($user->load(['roles', 'campuses']));
    }

    public function update(Request $request, User $user): UserResource
    {
        $actor = $request->user();
        AccessControl::assertCanManageUser($actor, $user);

        $data = $request->validate([
            'name' => ['required', 'string', 'max:255'],
            'email' => ['required', 'string', 'email', 'max:255', Rule::unique('users', 'email')->ignore($user->id)],
            // Optional on update: blank keeps the current password.
            'password' => ['nullable', 'string', Password::defaults()],
            'is_active' => ['sometimes', 'boolean'],
            'role_ids' => ['array'],
            'role_ids.*' => ['integer', 'exists:roles,id'],
            // Campuses the user is limited to. Empty = every campus.
            'campus_ids' => ['array'],
            'campus_ids.*' => ['integer', 'distinct', 'exists:campuses,id'],
        ]);

        $roles = Role::with('permissions')->findMany($data['role_ids'] ?? []);
        $isSelf = $actor->is($user);
        $deactivating = array_key_exists('is_active', $data) && ! $data['is_active'];
        $losingSuper = ! $roles->contains(fn (Role $r) => $r->is_super);

        // Only check roles the actor is adding; keeping a role someone else gave is always allowed.
        AccessControl::assertCanAssignRoles($actor, $roles->whereNotIn('id', $user->roles->pluck('id')));

        // Only when the campuses change: saving a user whose campuses someone else chose is still allowed.
        $campusIds = array_map('intval', $data['campus_ids'] ?? []);
        $currentIds = $user->campusIds() ?? [];
        if (array_diff($campusIds, $currentIds) !== [] || array_diff($currentIds, $campusIds) !== []) {
            AccessControl::assertCanAssignCampuses($actor, $campusIds);
        }

        if (! empty($data['password']) || Str::lower($data['email']) !== Str::lower($user->email)) {
            AccessControl::assertCanChangeSignIn($actor, $user);
        }

        if ($isSelf && $deactivating) {
            throw ValidationException::withMessages(['is_active' => ['You cannot disable your own account.']]);
        }
        if ($isSelf && $user->isSuperAdmin() && $losingSuper) {
            throw ValidationException::withMessages(['role_ids' => ['You cannot remove the administrator role from yourself.']]);
        }
        if ($deactivating) {
            AccessControl::assertNotLastSuperAdmin($user, 'is_active', 'At least one active administrator is required.');
        }
        if ($losingSuper) {
            AccessControl::assertNotLastSuperAdmin($user, 'role_ids', 'At least one active administrator is required.');
        }

        $before = $this->accessSnapshot($user->load(['roles', 'campuses']));

        DB::transaction(function () use ($user, $data, $roles, $before) {
            $user->fill([
                'name' => $data['name'],
                'email' => $data['email'],
                'is_active' => $data['is_active'] ?? $user->is_active,
            ]);
            if (! empty($data['password'])) {
                $user->password = $data['password'];
            }
            $user->save();
            $user->roles()->sync($roles->pluck('id'));
            $user->campuses()->sync($data['campus_ids'] ?? []);
            $this->logAccessChange($user, $before);
        });

        $user->flushPermissionCache();

        return new UserResource($user->load(['roles', 'campuses']));
    }

    public function destroy(Request $request, User $user): JsonResponse
    {
        $actor = $request->user();
        AccessControl::assertCanManageUser($actor, $user);

        if ($actor->is($user)) {
            abort(422, 'You cannot delete your own account.');
        }
        AccessControl::assertNotLastSuperAdmin($user, 'user', 'At least one active administrator is required.');

        DB::transaction(function () use ($user) {
            $user->tokens()->delete();
            DB::table('sessions')->where('user_id', $user->id)->delete();
            $user->delete();
        });

        return response()->json(['message' => 'User deleted.']);
    }

    /**
     * Roles and campuses are saved with sync(), which fires no model event, so the change is logged
     * here, by name. These decide what a user may see and do, so every change must be in the audit log.
     */
    private function logAccessChange(User $user, array $before): void
    {
        $after = $this->accessSnapshot($user->load(['roles', 'campuses']));
        $changed = array_keys(array_filter($after, fn ($value, $key) => $value !== $before[$key], ARRAY_FILTER_USE_BOTH));

        if ($changed !== []) {
            ActivityLog::record($user, 'UserAccess', $user->id, 'updated', [
                'old' => Arr::only($before, $changed),
                'new' => Arr::only($after, $changed),
            ]);
        }
    }

    /** Role names and campus names, sorted so the same set always compares equal. Empty campuses = every campus. */
    private function accessSnapshot(User $user): array
    {
        return [
            'roles' => $user->roles->pluck('name')->sort()->values()->all(),
            'campuses' => $user->campuses->pluck('name_en')->sort()->values()->all(),
        ];
    }
}
