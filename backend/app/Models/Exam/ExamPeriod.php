<?php

namespace App\Models\Exam;

use App\Models\Campus;
use App\Models\Concerns\RecordsActivity;
use App\Models\Scopes\CampusScope;
use App\Models\User;
use Illuminate\Database\Eloquent\Attributes\ScopedBy;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;
use Illuminate\Database\Eloquent\Relations\HasMany;
use Illuminate\Support\Str;

/**
 * One retake exam event at one campus. Everything else (import, payment, schedule, roster) belongs to it.
 * Users limited to some campuses only ever see the periods of those campuses (CampusScope), which also
 * guards every /exam-periods/{period}/... URL because the route binding goes through the same scope.
 */
#[ScopedBy([CampusScope::class])]
class ExamPeriod extends Model
{
    use RecordsActivity;

    public const STATUS_DRAFT = 'draft';

    public const STATUS_LOCKED = 'locked';

    public const STATUS_CLOSED = 'closed';

    /** Timetable every new period starts with: [start, end]. */
    public const DEFAULT_SLOTS = [
        ['08:00', '09:30'],
        ['09:50', '11:20'],
        ['13:00', '14:30'],
        ['14:50', '16:20'],
    ];

    protected $guarded = ['id', 'public_code', 'created_at', 'updated_at'];

    /** Every period gets the random code used in its public student link. */
    protected static function booted(): void
    {
        static::creating(function (ExamPeriod $period) {
            $period->public_code ??= self::newPublicCode();
        });
    }

    public static function newPublicCode(): string
    {
        do {
            $code = Str::random(10);
        } while (self::withoutGlobalScopes()->where('public_code', $code)->exists());

        return $code;
    }

    /** Students only see a period's schedule once it is locked or closed. */
    public function isPublished(): bool
    {
        return in_array($this->status, [self::STATUS_LOCKED, self::STATUS_CLOSED], true);
    }

    protected function casts(): array
    {
        return ['start_date' => 'date', 'end_date' => 'date', 'locked_at' => 'datetime', 'roster_signers' => 'array', 'score_signers' => 'array', 'payment_signers' => 'array', 'lecturer_pay_signers' => 'array', 'lecturer_pay_price' => 'float'];
    }

    public function campus(): BelongsTo
    {
        return $this->belongsTo(Campus::class);
    }

    public function timeSlots(): HasMany
    {
        return $this->hasMany(ExamTimeSlot::class)->orderBy('start_time');
    }

    public function days(): HasMany
    {
        return $this->hasMany(ExamDay::class)->orderBy('exam_date');
    }

    public function candidates(): HasMany
    {
        return $this->hasMany(ExamCandidate::class);
    }

    public function registrations(): HasMany
    {
        return $this->hasMany(ExamRegistration::class);
    }

    public function sections(): HasMany
    {
        return $this->hasMany(ExamSection::class);
    }

    public function assignments(): HasMany
    {
        return $this->hasMany(ExamAssignment::class);
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function isLocked(): bool
    {
        return $this->status !== self::STATUS_DRAFT;
    }
}
