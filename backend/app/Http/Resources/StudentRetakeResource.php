<?php

namespace App\Http\Resources;

use App\Models\StudentRetake;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin StudentRetake */
class StudentRetakeResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'type' => $this->type,
            'year_level' => $this->year_level,
            'semester' => $this->semester,
            'subject' => $this->subject,
            'with_batch_id' => $this->with_batch_id,
            'with_batch' => $this->whenLoaded('withBatch', fn () => $this->withBatch?->code ?: $this->withBatch?->name_en),
            'note' => $this->note,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
