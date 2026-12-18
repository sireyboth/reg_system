<?php

namespace App\Http\Resources;

use App\Models\StudentProblem;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin StudentProblem */
class StudentProblemResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'note' => $this->note,
            'solved' => $this->solved_at !== null,
            'solved_at' => $this->solved_at?->toIso8601String(),
            'solved_by' => $this->whenLoaded('solver', fn () => $this->solver?->name),
            'created_by' => $this->whenLoaded('creator', fn () => $this->creator?->name),
            'created_at' => $this->created_at?->toIso8601String(),
            'student' => new StudentBriefResource($this->whenLoaded('student')),
        ];
    }
}
