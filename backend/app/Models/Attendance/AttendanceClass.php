<?php

namespace App\Models\Attendance;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\Concerns\RecordsActivity;
use App\Models\Exam\Lecturer;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\BelongsToMany;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Database\Eloquent\Relations\HasOne;
use Illuminate\Database\Eloquent\SoftDeletes;

/** One subject taught to one class for a term: who, where, which days and when it starts. */
class AttendanceClass extends Model
{
    // A deleted class is hidden everywhere but keeps its list, attendance and scores.
    // Raw queries that join attendance_classes must skip deleted_at themselves (ReportCard).
    use RecordsActivity, SoftDeletes;

    private const DAY_NAMES = [1 => 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'weekdays' => 'array',
            'major_ids' => 'array',
            'grade_max' => 'array',
            'auto_fill' => 'boolean',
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

    /** deleted_by: the log line itself says who. attendance_term_id: follows the dates, which are logged. */
    protected function activityIgnoredColumns(): array
    {
        return ['deleted_by', 'attendance_term_id'];
    }

    /** Names and days in words: the Audit Log has no list to look these columns up in. */
    protected function activityValues(array $values): array
    {
        $list = fn (string $key): array => (array) json_decode((string) $values[$key], true);

        $text = [];
        foreach ($values as $key => $value) {
            match (true) {
                $key === 'lecturer_id' => $text['lecturer'] = $value ? Lecturer::query()->whereKey($value)->value('name_en') ?? '#'.$value : null,
                $key === 'major_ids' => $text['majors'] = Major::query()->whereKey($list($key))->orderBy('name_en')->pluck('name_en')->implode(', ') ?: null,
                $key === 'major_id' => null, // always follows major_ids
                $key === 'weekdays' => $text[$key] = implode(', ', array_map(fn ($day) => self::DAY_NAMES[$day] ?? $day, $list($key))),
                $key === 'grade_max' => $text[$key] = $value === null ? null : $list($key),
                $key === 'auto_fill' => $text[$key] = (bool) $value,
                $key === 'disabled_at' => $text['disabled'] = $value !== null,
                in_array($key, ['start_time', 'end_time'], true) => $text[$key] = substr((string) $value, 0, 5),
                str_ends_with($key, 's_on') => $text[$key] = $value === null ? null : substr((string) $value, 0, 10),
                default => $text[$key] = $value,
            };
        }

        return $text;
    }

    /**
     * Classes this user may see: a user linked to a lecturer sees only that lecturer's classes;
     * other staff see every class of their campuses.
     */
    public function scopeVisibleTo(Builder $query, User $user): Builder
    {
        $lecturerId = Lecturer::query()->where('user_id', $user->id)->value('id');
        if ($lecturerId !== null) {
            // A disabled class is the office's business only.
            return $query->where('lecturer_id', $lecturerId)->whereNull('disabled_at');
        }
        // A lecturer's own account whose lecturer was deleted: nothing, never the whole office list.
        if (LecturerAccounts::isLecturerAccount($user)) {
            return $query->whereRaw('1 = 0');
        }

        return $query->when($user->campusIds() !== null, fn ($q) => $q->whereIn('campus_id', $user->campusIds()));
    }

    /** Today on campus (Phnom Penh), not the server's UTC date. */
    public static function localToday(): CarbonImmutable
    {
        return CarbonImmutable::now((string) config('attendance.timezone'))->startOfDay();
    }

    /**
     * Classes that meet today: today is one of their weekdays, inside the term or the make-up weeks.
     * A class whose session was opened today on another weekday (a moved lesson) counts too.
     */
    public function scopeMeetingToday(Builder $query): Builder
    {
        $today = self::localToday();
        $date = $today->format('Y-m-d');

        return $query->whereNull('disabled_at')->where(fn ($q) => $q
            ->where(fn ($w) => $w
                ->whereJsonContains('weekdays', $today->dayOfWeekIso)
                ->where(fn ($d) => $d
                    ->where(fn ($t) => $t->whereDate('starts_on', '<=', $date)->whereDate('ends_on', '>=', $date))
                    ->orWhere(fn ($m) => $m->whereDate('makeup_starts_on', '<=', $date)->whereDate('makeup_ends_on', '>=', $date))))
            ->orWhereHas('todaySession'));
    }

    /** Is this date (Y-m-d) one of the class days of the term? Any other date is a make-up or substitute day. */
    public function meetsOn(string $date): bool
    {
        return in_array(CarbonImmutable::parse($date)->dayOfWeekIso, array_map('intval', (array) $this->weekdays), true)
            && $date >= $this->starts_on->format('Y-m-d') && $date <= $this->ends_on->format('Y-m-d');
    }

    /** Is it class time now? From a little before the start until the end. */
    public function onTime(): bool
    {
        $now = CarbonImmutable::now((string) config('attendance.timezone'));
        $from = $now->setTimeFromTimeString($this->start_time)->subMinutes((int) config('attendance.open_early_minutes'));

        return $now->betweenIncluded($from, $now->setTimeFromTimeString($this->end_time));
    }

    /** Inside the make-up weeks the office set after the term. */
    public function inMakeupWeeks(string $date): bool
    {
        return $this->makeup_starts_on && $this->makeup_ends_on
            && $date >= $this->makeup_starts_on->format('Y-m-d') && $date <= $this->makeup_ends_on->format('Y-m-d');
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

    /** The majors in the class; empty = every major. @return list<int> */
    public function majorIds(): array
    {
        return array_map('intval', $this->major_ids ?: array_filter([$this->major_id]));
    }

    /**
     * The most each part of the E-Grade gives in this class (100 together): the lecturer's own, or the standard.
     *
     * @return array<string, int>
     */
    public function gradeMax(): array
    {
        $standard = (array) config('attendance.grade_max');

        // The standard's order, whatever order the database returns the JSON in.
        return $this->grade_max ? array_map('intval', [...$standard, ...array_intersect_key($this->grade_max, $standard)]) : $standard;
    }

    /** One major goes in major_id, several in major_ids. @param  list<int>  $ids */
    public static function majorColumns(array $ids): array
    {
        $ids = self::sortedIds($ids);

        return ['major_id' => count($ids) === 1 ? $ids[0] : null, 'major_ids' => count($ids) > 1 ? $ids : null];
    }

    /** @return list<int> */
    public static function sortedIds(array $ids): array
    {
        $ids = array_values(array_unique(array_map('intval', $ids)));
        sort($ids);

        return $ids;
    }

    /** "5:30 - 8:30 PM" as on the sheets. */
    public function timeText(): string
    {
        $start = CarbonImmutable::parse($this->start_time);
        $end = CarbonImmutable::parse($this->end_time);

        return $start->format($start->format('A') === $end->format('A') ? 'g:i' : 'g:i A').' - '.$end->format('g:i A');
    }

    /** Students in the class now. */
    public function students(): BelongsToMany
    {
        return $this->everyStudent()->wherePivotNull('left_on');
    }

    /** Students in the class now or before (see ClassRoster). */
    public function everyStudent(): BelongsToMany
    {
        return $this->belongsToMany(Student::class, 'attendance_class_students')->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)
            ->withPivot('added_by_hand', 'remark', 'admin_note', 'joined_on', 'left_on')->withTimestamps();
    }

    public function sessions(): HasMany
    {
        return $this->hasMany(AttendanceSession::class);
    }

    public function todaySession(): HasOne
    {
        return $this->hasOne(AttendanceSession::class)->where('date', self::localToday()->format('Y-m-d'));
    }
}
