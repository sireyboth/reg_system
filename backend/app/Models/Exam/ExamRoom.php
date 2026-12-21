<?php

namespace App\Models\Exam;

use App\Models\Campus;
use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * An exam room of one campus. Seats are numbered 1..capacity. A period's schedule only ever offers
 * the rooms of the period's own campus (scopeForPeriod). There is deliberately no global campus scope:
 * old schedules keep showing their room even if it was later moved to another campus.
 */
class ExamRoom extends Model
{
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['campus_id' => 'integer', 'is_active' => 'boolean', 'capacity' => 'integer', 'sort_order' => 'integer'];
    }

    public function campus(): BelongsTo
    {
        return $this->belongsTo(Campus::class);
    }

    /** Rooms that may be used by this period: the ones of its campus. */
    public function scopeForPeriod(Builder $query, ExamPeriod $period): Builder
    {
        return $period->campus_id
            ? $query->where('campus_id', $period->campus_id)
            : $query->whereNull('campus_id');
    }

    public function scopeOrdered(Builder $query): Builder
    {
        return $query->orderBy('sort_order')->orderBy('code');
    }

    public function scopeActive(Builder $query): Builder
    {
        return $query->where('is_active', true);
    }
}
