<?php

namespace App\Http\Resources;

use App\Models\Student;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * One registration (ID + Major + Batch) as the Digital Docs portal shows it to the student who owns
 * it: who they are and what they study. No birth date, family or payment data. The phone is included
 * because the request form starts with it (the student can correct it there).
 *
 * @mixin Student
 */
class PortalRegistrationResource extends JsonResource
{
    public const RELATIONS = ['major.faculty', 'batch', 'campus', 'shift'];

    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'student_code' => $this->student_code,
            'name_en' => $this->name_en,
            'name_kh' => $this->name_kh,
            'phone' => $this->phone,
            'major' => StudentResource::lookup($this->major),
            'faculty' => StudentResource::lookup($this->major?->faculty),
            'batch' => StudentResource::lookup($this->batch),
            'campus' => StudentResource::lookup($this->campus),
            'shift' => StudentResource::lookup($this->shift),
            'year_level' => $this->current_year_level,
            'semester' => $this->current_semester,
            'deleted' => $this->trashed(),
        ];
    }
}
