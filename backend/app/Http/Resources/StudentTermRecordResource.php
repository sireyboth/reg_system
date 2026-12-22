<?php

namespace App\Http\Resources;

use App\Models\StudentTermRecord;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin StudentTermRecord */
class StudentTermRecordResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'label' => $this->label(),
            'year_level' => $this->year_level,
            'semester' => $this->semester,
            'academic_year_id' => $this->academic_year_id,
            'academic_year' => StudentResource::lookup($this->academicYear),
            'class_group_id' => $this->class_group_id,
            'class_group' => StudentResource::lookup($this->classGroup),
            'status' => $this->status,
            'is_paid' => $this->is_paid,
            'registered_at' => $this->registered_at?->toIso8601String(),
            'note' => $this->note,
            'created_at' => $this->created_at?->toIso8601String(),
        ];
    }
}
