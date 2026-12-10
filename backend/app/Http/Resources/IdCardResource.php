<?php

namespace App\Http\Resources;

use App\Models\Student;
use App\Services\Students\StudentPhotos;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Exactly what is printed on a student ID card, nothing more. Load Student::ID_CARD_RELATIONS.
 *
 * @mixin Student
 */
class IdCardResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        return [
            'id' => $this->id,
            'student_code' => $this->student_code,
            'name_en' => $this->name_en,
            'name_kh' => $this->name_kh,
            'major' => StudentResource::lookup($this->major),
            'faculty' => StudentResource::lookup($this->major?->faculty),
            'shift' => StudentResource::lookup($this->shift),
            'campus' => StudentResource::lookup($this->campus),
            'photo_url' => StudentPhotos::url($this->photo_path),
            // What the QR code contains: the ID number, so a scanner can look the student up.
            'qr_value' => $this->student_code,
            'issue_date' => now()->toDateString(),
        ];
    }
}
