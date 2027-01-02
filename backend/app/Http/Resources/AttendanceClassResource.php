<?php

namespace App\Http\Resources;

use App\Models\Attendance\AttendanceClass;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\JsonResource;

/** @mixin AttendanceClass */
class AttendanceClassResource extends JsonResource
{
    public function toArray(Request $request): array
    {
        $name = fn ($m) => $m ? ['id' => $m->id, 'label' => $m->code ?: $m->name_en, 'name' => $m->name_en] : null;

        return [
            'id' => $this->id,
            'subject' => $this->subject,
            'disabled' => $this->disabled_at !== null,
            'campus' => $name($this->campus),
            'batch' => $name($this->batch),
            'shift' => $name($this->shift),
            'major' => $name($this->major),
            'major_ids' => $this->majorIds(),
            'admin_note' => $this->admin_note,
            'auto_fill' => $this->auto_fill ?? true,
            'class_group' => $name($this->classGroup),
            'lecturer' => $this->lecturer ? ['id' => $this->lecturer->id, 'code' => $this->lecturer->code, 'name' => $this->lecturer->name_en, 'name_kh' => $this->lecturer->name_kh] : null,
            'academic_year_id' => $this->academic_year_id,
            'year_level' => $this->year_level,
            'semester' => $this->semester,
            'room' => $this->room,
            'weekdays' => $this->weekdays,
            'start_time' => substr((string) $this->start_time, 0, 5),
            'end_time' => substr((string) $this->end_time, 0, 5),
            'late_after_minutes' => $this->late_after_minutes,
            'periods_per_meeting' => $this->periods_per_meeting,
            'makeup_starts_on' => $this->makeup_starts_on?->format('Y-m-d'),
            'makeup_ends_on' => $this->makeup_ends_on?->format('Y-m-d'),
            'faculty' => $this->major?->faculty ? ['id' => $this->major->faculty->id, 'label' => $this->major->faculty->code ?: $this->major->faculty->name_en, 'name' => $this->major->faculty->name_en] : null,
            'starts_on' => $this->starts_on?->format('Y-m-d'),
            'ends_on' => $this->ends_on?->format('Y-m-d'),
            'students_count' => $this->whenCounted('students'),
            'sessions_count' => $this->whenCounted('sessions'),
            // Only on the list of deleted classes.
            'deleted_at' => $this->when($this->deleted_at !== null, fn () => $this->deleted_at->toIso8601String()),
            'deleted_by' => $this->when($this->deleted_at !== null, fn () => $this->deleted_by_name),
            // Only on the class list: today's session, or null when it was not opened yet.
            'today_session' => $this->whenLoaded('todaySession', fn () => $this->todaySession ? ['id' => $this->todaySession->id, 'is_open' => $this->todaySession->isOpen()] : null),
        ];
    }
}
