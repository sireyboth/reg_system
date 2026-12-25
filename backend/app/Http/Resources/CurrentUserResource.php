<?php

namespace App\Http\Resources;

use App\Services\Attendance\LecturerAccounts;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** The signed-in user as the SPA sees it: identity, roles and the flat list of permission keys. */
class CurrentUserResource extends JsonResource
{
    public static $wrap = null;

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'is_super' => $this->isSuperAdmin(),
            'roles' => $this->roles->map(fn ($role) => ['id' => $role->id, 'name' => $role->name])->values(),
            'must_change_password' => $this->must_change_password,
            'is_lecturer' => LecturerAccounts::isLecturerAccount($this->resource),
            'campus_ids' => $this->campusIds(),
            'permissions' => $this->permissionKeys(),
        ];
    }
}
