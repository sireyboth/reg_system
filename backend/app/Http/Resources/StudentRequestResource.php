<?php

namespace App\Http\Resources;

use App\Models\StudentRequest;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/**
 * A Digital Docs request. The student sees their own request and the decision; staff (forStaff())
 * also see the phone on the student record and which signed-in user recorded the decision.
 * Load `student` with PortalRegistrationResource::RELATIONS.
 *
 * @mixin StudentRequest
 */
class StudentRequestResource extends JsonResource
{
    private bool $staff = false;

    public function forStaff(): static
    {
        $this->staff = true;

        return $this;
    }

    public function toArray(Request $request): array
    {
        [, $labelEn, $labelKm] = StudentRequest::TYPES[$this->type] ?? [null, $this->type, $this->type];

        return [
            'id' => $this->id,
            'reference' => $this->reference,
            'type' => $this->type,
            'type_label' => ['en' => $labelEn, 'km' => $labelKm],
            // Path of the public page the QR code opens (the frontend adds its own origin).
            'check_path' => '/docs/check/'.$this->public_token,
            'status' => $this->status,
            'phone' => $this->phone,
            'request_date' => $this->request_date?->toDateString(),
            'return_date' => $this->return_date?->toDateString(),
            'reason' => $this->reason,
            'attachment' => [
                'name' => $this->attachment_name,
                'mime' => $this->attachment_mime,
                'size' => $this->attachment_size,
            ],
            'submitted_at' => $this->created_at?->toIso8601String(),
            'decided_at' => $this->decided_at?->toIso8601String(),
            'decided_by_name' => $this->decided_by_name,
            'decision_note' => $this->decision_note,
            'student' => $this->whenLoaded('student', fn () => $this->student ? (new PortalRegistrationResource($this->student))->resolve($request) : null),
            $this->mergeWhen($this->staff, fn () => [
                'phone_on_file' => $this->student?->phone,
                'decided_by_user' => $this->whenLoaded('decider', fn () => $this->decider?->name),
            ]),
        ];
    }
}
