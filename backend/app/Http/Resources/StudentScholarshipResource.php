<?php

namespace App\Http\Resources;

use App\Models\StudentScholarship;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin StudentScholarship */
class StudentScholarshipResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'source' => $this->source,
            'discount' => $this->discount,
            'scholarship_type' => $this->scholarship_type,
            'given_by' => $this->given_by,
            'is_approved' => $this->is_approved,
            'year_level' => $this->year_level,
            'semester' => $this->semester,
            'approved_at' => $this->approved_at?->toDateString(),
            'note' => $this->note,
        ];
    }
}
