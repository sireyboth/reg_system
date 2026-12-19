<?php

namespace App\Models\Attendance;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\Exam\Lecturer;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;

/** One subject taught to one class for a term: who, where, which days and when it starts. */
class AttendanceClass extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'weekdays' => 'array',
            'starts_on' => 'date:Y-m-d',
            'ends_on' => 'date:Y-m-d',
            'year_level' => 'integer',
            'semester' => 'integer',
            'late_after_minutes' => 'integer',
            'periods_per_meeting' => 'integer',
            'makeup_starts_on' => 'date:Y-m-d',
            'makeup_ends_on' => 'date:Y-m-d',
        ];
    }

    /**
     * Classes this user may see: a user linked to a lecturer sees only that lecturer's classes;
     * other staff see every class of their campuses.
     */
    public function scopeVisibleTo(Builder $query, User $user): Builder
    {
        $lecturerId = Lecturer::query()->where('user_id', $user->id)->value('id');
        if ($lecturerId !== null) {
            return $query->where('lecturer_id', $lecturerId);
        }

        return $query->when($user->campusIds() !== null, fn ($q) => $q->whereIn('campus_id', $user->campusIds()));
    }

    public function campus(): BelongsTo
    {
        return $this->belongsTo(Campus::class);
    }

    public function batch(): BelongsTo
    {
        return $this->belongsTo(Batch::class);
    }

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    public function major(): BelongsTo
    {
        return $this->belongsTo(Major::class);
    }

    public function classGroup(): BelongsTo
    {
        return $this->belongsTo(ClassGroup::class);
    }

    public function lecturer(): BelongsTo
    {
        return $this->belongsTo(Lecturer::class);
    }

    public function students(): BelongsToMany
    {
        return $this->belongsToMany(Student::class, 'attendance_class_students')->withPivot('added_by_hand', 'remark')->withTimestamps();
    }

    public function sessions(): HasMany
    {
        return $this->hasMany(AttendanceSession::class);
    }
}
