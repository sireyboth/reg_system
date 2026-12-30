<?php

namespace App\Models\Attendance;

use App\Models\Student;
use App\Models\User;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One message to a parent. Written when the office confirms, as Telegram itself cannot report back. */
class ParentSend extends Model
{
    public const UPDATED_AT = null;

    protected $guarded = ['id', 'created_at'];

    /** Everything sent for a student ID (any of its registrations), newest first. */
    public static function historyOf(string $studentCode): array
    {
        $ids = Student::query()->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)->where('student_code', $studentCode)->pluck('id');

        return self::query()->with(['sender:id,name', 'attendanceClass:id,subject'])->whereIn('student_id', $ids)->orderByDesc('id')->get()
            ->map(fn (self $s) => [
                'id' => $s->id, 'kind' => $s->kind, 'year_level' => $s->year_level, 'semester' => $s->semester,
                'subject' => $s->attendanceClass?->subject, 'sent_to' => $s->sent_to,
                'sent_by' => $s->sender?->name, 'sent_at' => $s->created_at->toIso8601String(),
            ])->all();
    }

    public function sender(): BelongsTo
    {
        return $this->belongsTo(User::class, 'sent_by');
    }

    public function attendanceClass(): BelongsTo
    {
        // History: the subject is still shown after its class was deleted.
        return $this->belongsTo(AttendanceClass::class)->withTrashed();
    }
}
