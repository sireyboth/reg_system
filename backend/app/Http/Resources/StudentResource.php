<?php

namespace App\Http\Resources;

use App\Models\CampusTransfer;
use App\Models\Student;
use App\Models\StudentPreviousEducation;
use App\Models\StudentTransfer;
use App\Services\Grading\GradingService;
use App\Services\Students\StudentPhotos;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin Student */
class StudentResource extends JsonResource
{
    /** {id, code, name_en, name_kh} for a dropdown value, or null. */
    public static function lookup(?Model $model): ?array
    {
        return $model ? [
            'id' => $model->id,
            'code' => $model->code,
            'name_en' => $model->name_en,
            'name_kh' => $model->name_kh,
        ] : null;
    }

    public function toArray(Request $request): array
    {
        $date = fn ($value) => $value?->toDateString();

        return [
            'id' => $this->id,
            'student_code' => $this->student_code,
            'name_kh' => $this->name_kh,
            'name_en' => $this->name_en,
            'surname' => $this->surname,
            'given_name' => $this->given_name,
            'en_surname' => $this->en_surname,
            'en_given_name' => $this->en_given_name,
            'kh_surname' => $this->kh_surname,
            'kh_given_name' => $this->kh_given_name,
            // The ID card photo, so the edit form can show and replace it.
            'photo_url' => StudentPhotos::url($this->photo_path),
            'gender' => $this->gender,
            'date_of_birth' => $date($this->date_of_birth),
            'age' => $this->age(),
            'status' => $this->status,
            'registered_at' => $date($this->registered_at),
            'current_year_level' => $this->current_year_level,
            'current_semester' => $this->current_semester,
            'current_term' => $this->current_year_level ? "Y{$this->current_year_level}S{$this->current_semester}" : null,
            // Only the list query selects it; elsewhere it is null.
            'current_term_status' => $this->current_term_status,

            'batch' => $this->whenLoaded('batch', fn () => self::lookup($this->batch)),
            'degree_type' => $this->whenLoaded('degreeType', fn () => self::lookup($this->degreeType)),
            'shift' => $this->whenLoaded('shift', fn () => self::lookup($this->shift)),
            'major' => $this->whenLoaded('major', fn () => self::lookup($this->major)),
            'faculty' => $this->whenLoaded('major', fn () => self::lookup($this->major?->faculty)),
            'campus' => $this->whenLoaded('campus', fn () => self::lookup($this->campus)),
            'intake' => $this->whenLoaded('intake', fn () => self::lookup($this->intake)),
            'class_group' => $this->whenLoaded('classGroup', fn () => self::lookup($this->classGroup)),

            // Raw ids, for filling the edit form.
            'batch_id' => $this->batch_id,
            'degree_type_id' => $this->degree_type_id,
            'shift_id' => $this->shift_id,
            'major_id' => $this->major_id,
            'campus_id' => $this->campus_id,
            'intake_id' => $this->intake_id,
            'class_group_id' => $this->class_group_id,

            'phone' => $this->phone,

            // ---- Detail view only (the controller loads Student::DETAIL_RELATIONS) ----
            $this->mergeWhen($this->relationLoaded('termRecords'), fn () => [
                'nationality' => $this->nationality,
                'father_phone' => $this->father_phone,
                'mother_phone' => $this->mother_phone,
                'parent_telegram' => $this->parent_telegram,
                'place_of_birth' => $this->place_of_birth,
                'place_of_birth_en' => $this->place_of_birth_en,
                'place_of_birth_kh' => $this->place_of_birth_kh,
                'current_address_en' => $this->current_address_en,
                'current_address_kh' => $this->current_address_kh,
                'academic_year' => $this->academic_year,
                'address' => $this->address,
                'occupation' => $this->occupation,
                'marital_status' => $this->marital_status,
                'absent_option_id' => $this->absent_option_id,
                'paid_option_id' => $this->paid_option_id,
                'absent' => self::lookup($this->absentOption),
                'paid_from_acc' => self::lookup($this->paidOption),
                'account_approval_option_id' => $this->account_approval_option_id,
                'account_approval' => self::lookup($this->accountApprovalOption),
                'account_approved_at' => $date($this->account_approved_at),
                'note' => $this->note,
                'previous_education' => $this->previousEducation?->only(StudentPreviousEducation::FIELDS),
                'transfer' => $this->transfer ? [
                    ...$this->transfer->only(StudentTransfer::FIELDS),
                    'new_major' => self::lookup($this->transfer->newMajor),
                ] : null,
                'term_records' => StudentTermRecordResource::collection($this->termRecords),
                // Semester record id => the campus of that semester, worked out from the campus transfers.
                'term_campuses' => (object) CampusTransfer::campusesOf($this->resource),
                // Calculated on demand from results and paid ticks, never typed.
                'scoring' => app(GradingService::class)->summary($this->resource),
                'scholarships' => StudentScholarshipResource::collection($this->scholarships),
                'status_histories' => $this->statusHistories->map(fn ($h) => [
                    'id' => $h->id,
                    'from_status' => $h->from_status,
                    'to_status' => $h->to_status,
                    'reason' => $h->reason,
                    'effective_date' => $date($h->effective_date),
                    'changed_by' => $h->changedBy?->name,
                ])->values(),
                'created_by' => $this->createdBy?->name,
                'created_at' => $this->created_at?->toIso8601String(),
                'updated_at' => $this->updated_at?->toIso8601String(),
            ]),
        ];
    }
}
