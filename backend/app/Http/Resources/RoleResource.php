<?php

namespace App\Http\Resources;

use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

class RoleResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'name' => $this->name,
            'description' => $this->description,
            'is_super' => $this->is_super,
            'users_count' => $this->whenCounted('users'),
            'permissions' => $this->is_super
                ? \App\Models\Permission::catalogKeys()
                : $this->permissions->pluck('key')->sort()->values(),
        ];
    }
}
