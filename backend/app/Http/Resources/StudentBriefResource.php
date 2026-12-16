<?php

namespace App\Http\Resources;

use App\Models\Student;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Just enough to recognise a student (picker, Retake & Add Subject list, Student's Problem list).
 * No phone, birth date or family data.
 *
 * @mixin Student
 */
class StudentBriefResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'student_code' => $this->student_code,
            'name_en' => $this->name_en,
            'name_kh' => $this->name_kh,
            'major' => $this->whenLoaded('major', fn () => $this->major?->name_en),
            'batch' => $this->whenLoaded('batch', fn () => $this->batch?->code ?: $this->batch?->name_en),
            'retake_count' => $this->when(isset($this->retake_count), fn () => (int) $this->retake_count),
            'add_count' => $this->when(isset($this->add_count), fn () => (int) $this->add_count),
        ];
    }
}
