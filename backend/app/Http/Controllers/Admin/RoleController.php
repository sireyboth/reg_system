<?php

namespace App\Http\Controllers\Admin;

use App\Http\Controllers\Controller;
use App\Http\Resources\RoleResource;
use App\Models\ActivityLog;
use App\Models\Permission;
use App\Models\Role;
use App\Support\AccessControl;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/** Routes are guarded by permission:roles.* middleware in routes/api.php. */
class RoleController extends Controller
{
    public function index(): AnonymousResourceCollection
    {
        $roles = Role::query()->with('permissions')->withCount('users')->orderByDesc('is_super')->orderBy('name')->get();

        return RoleResource::collection($roles);
    }

    /** The menu x action matrix the role editor renders. */
    public function catalog(): JsonResponse
    {
        $menus = [];
        foreach (config('permissions.menus') as $key => $menu) {
            $menus[] = [
                'key' => $key,
                'label' => $menu['label'],
                'group' => $menu['group'],
                'actions' => $menu['actions'],
            ];
        }

        return response()->json([
            'menus' => $menus,
            'action_labels' => config('permissions.action_labels'),
        ]);
    }

    public function store(Request $request): RoleResource
    {
        $data = $this->validated($request);
        AccessControl::assertCanGrantPermissions($request->user(), $data['permissions']);

        $role = DB::transaction(function () use ($data) {
            $role = Role::create(['name' => $data['name'], 'description' => $data['description'] ?? null]);
            $role->permissions()->sync(Permission::whereIn('key', $data['permissions'])->pluck('id'));
            $this->logPermissionChange($role, []);

            return $role;
        });

        return new RoleResource($role->load('permissions')->loadCount('users'));
    }

    public function update(Request $request, Role $role): RoleResource
    {
        if ($role->is_super) {
            abort(422, 'The administrator role always has every permission and cannot be edited.');
        }

        $data = $this->validated($request, $role);
        $current = $role->permissions()->pluck('key')->all();
        // Only newly added keys need checking; keeping what is already there is allowed.
        AccessControl::assertCanGrantPermissions($request->user(), array_values(array_diff($data['permissions'], $current)));

        DB::transaction(function () use ($role, $data, $current) {
            $role->update(['name' => $data['name'], 'description' => $data['description'] ?? null]);
            $role->permissions()->sync(Permission::whereIn('key', $data['permissions'])->pluck('id'));
            $this->logPermissionChange($role, $current);
        });

        return new RoleResource($role->load('permissions')->loadCount('users'));
    }

    public function destroy(Role $role): JsonResponse
    {
        if ($role->is_super) {
            abort(422, 'The administrator role cannot be deleted.');
        }

        $role->delete();

        return response()->json(['message' => 'Role deleted.']);
    }

    /** Permissions are saved with sync(), which fires no model event, so the change is logged here. */
    private function logPermissionChange(Role $role, array $before): void
    {
        $before = collect($before)->sort()->values()->all();
        $after = $role->permissions()->pluck('key')->sort()->values()->all();

        if ($before !== $after) {
            ActivityLog::record($role, 'RolePermissions', $role->id, 'updated', [
                'old' => ['permissions' => $before],
                'new' => ['permissions' => $after],
            ]);
        }
    }

    private function validated(Request $request, ?Role $role = null): array
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:100', Rule::unique('roles', 'name')->ignore($role?->id)],
            'description' => ['nullable', 'string', 'max:255'],
            'permissions' => ['array'],
            'permissions.*' => ['string', Rule::in(Permission::catalogKeys())],
        ]);
        $data['permissions'] = array_values(array_unique($data['permissions'] ?? []));

        // A menu added to config/permissions.php only reaches the permissions table through
        // `permissions:sync`. If that was not run after a deploy, sync() below would silently drop the
        // new keys and the role would look "not saved": add the missing keys first.
        if (Permission::query()->whereIn('key', $data['permissions'])->count() < count($data['permissions'])) {
            Permission::syncCatalog();
        }

        return $data;
    }
}
