<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class UserResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'email' => $this->email,
            'is_active' => $this->is_active,
            'is_super' => $this->isSuperAdmin(),
            'last_login_at' => $this->last_login_at?->toIso8601String(),
            'created_at' => $this->created_at?->toIso8601String(),
            'campus_ids' => $this->campuses->pluck('id')->values(),
            'campuses' => $this->campuses->map(fn ($c) => ['id' => $c->id, 'name_en' => $c->name_en, 'name_kh' => $c->name_kh])->values(),
            'roles' => $this->roles->map(fn ($role) => ['id' => $role->id, 'name' => $role->name])->values(),
        ];
    }
}
