<?php

namespace App\Http\Resources;

use App\Models\Exam\Lecturer;
use App\Services\Attendance\LecturerAccounts;
use App\Services\Attendance\LecturerPhotos;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** The signed-in user as the SPA sees it: identity, roles and the flat list of permission keys. */
class CurrentUserResource extends JsonResource
{
    public static $wrap = null;

    public function toArray(Request $request): array
    {
        $isLecturer = LecturerAccounts::isLecturerAccount($this->resource);
        $lecturer = $isLecturer ? Lecturer::query()->where('user_id', $this->id)->first() : null;

        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'is_super' => $this->isSuperAdmin(),
            'awp_units' => $this->awpUnits(),
            'roles' => $this->roles->map(fn ($role) => ['id' => $role->id, 'name' => $role->name])->values(),
            'is_lecturer' => $isLecturer,
            'avatarUrl' => $lecturer ? LecturerPhotos::url($lecturer) : null,
            'campus_ids' => $this->campusIds(),
            'permissions' => $this->permissionKeys(),
        ];
    }
}
