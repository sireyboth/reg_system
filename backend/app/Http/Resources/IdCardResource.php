<?php

namespace App\Http\Resources;

use App\Models\Student;
use App\Services\IdCards\CardLinks;
use App\Services\IdCards\CardProgram;
use App\Services\IdCards\CardValidity;
use App\Services\IdCards\PortalSignIns;
use App\Services\Students\StudentPhotos;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * Exactly what is printed on a student ID card, plus whether it is valid. Load Student::ID_CARD_RELATIONS
 * (and CardValidity::withCurrentStatus() for lists, so the status costs no query per student).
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
            // Cards always print the English name in capitals, however it was typed in the student list.
            'name_en' => mb_strtoupper((string) $this->name_en),
            'name_kh' => $this->name_kh,
            'major' => StudentResource::lookup($this->major),
            'faculty' => StudentResource::lookup($this->major?->faculty),
            'shift' => StudentResource::lookup($this->shift),
            'campus' => StudentResource::lookup($this->campus),
            'batch' => ($batch = StudentResource::lookup($this->batch))
                ? ['code' => self::batchNumber($this->batch->code ?? $this->batch->name_en), 'name_en' => self::batchNumber($this->batch->name_en)] + $batch
                : null,
            // For the heading of the printing list ("Batch 21, Year 4, Semester 1").
            'year_level' => $this->current_year_level,
            'semester' => $this->current_semester,
            'photo_url' => StudentPhotos::url($this->photo_path),
            // What the QR code contains: a signed link to the public page that shows this card.
            'qr_value' => CardLinks::url($this->resource),
            'issue_date' => now()->toDateString(),
            // Which card artwork to print on: bachelor (blue), master (green) or phd (gold).
            'design' => CardProgram::of($this->degreeType?->code),
            // Staff only (removed from the public pages): until when an admin's special upload pass runs.
            // Staff only (removed from the public pages): portal sign-ins used out of the limit, and when they reset by themselves.
            'portal_sign_ins' => ['used' => PortalSignIns::used($this->resource), 'limit' => PortalSignIns::limit(), 'resets_at' => PortalSignIns::resetsAt($this->resource)?->toIso8601String()],
            'upload_pass_until' => $this->photo_upload_pass_until?->isFuture() ? $this->photo_upload_pass_until->toIso8601String() : null,
            // Staff only (removed from the public pages): when the card was printed / exported as PDF (CardOutput).
            'printed_at' => $this->card_printed_at?->toIso8601String(),
            'exported_at' => $this->card_exported_at?->toIso8601String(),
            // Not printed: whether the card may be printed and scans as valid (CardValidity), and the
            // status of the current semester that decides it (Dropout, Deferred...).
            'term_status' => CardValidity::currentStatus($this->resource),
            'card_valid' => CardValidity::isValid($this->resource),
        ];
    }

    /**
     * Batches print as their number only: "G12" -> "12", "Batch 21" -> "21". A batch without any
     * digit keeps its name.
     */
    public static function batchNumber(?string $value): ?string
    {
        return preg_match('/\d+/', (string) $value, $m) ? $m[0] : $value;
    }
}
