<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** A short notice from the office on the students' start page (/home), shown from starts_on to ends_on. */
class HomeNotice extends Model
{
    use RecordsActivity;

    public const STATES = ['showing', 'planned', 'ended'];

    protected $fillable = ['title_km', 'title_en', 'body_km', 'body_en', 'starts_on', 'ends_on', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return ['starts_on' => 'date:Y-m-d', 'ends_on' => 'date:Y-m-d'];
    }

    public function creator(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    /** Today in Phnom Penh: the server's own clock is UTC, so a notice would start 7 hours late. */
    public static function today(): string
    {
        return CarbonImmutable::now((string) config('attendance.timezone'))->toDateString();
    }

    /** whereDate: SQLite keeps a time on a date column, so a plain comparison would miss the last day. */
    public function scopeInState(Builder $query, string $state): Builder
    {
        $today = self::today();

        return match ($state) {
            'showing' => $query->whereDate('starts_on', '<=', $today)->whereDate('ends_on', '>=', $today),
            'planned' => $query->whereDate('starts_on', '>', $today),
            'ended' => $query->whereDate('ends_on', '<', $today),
            default => $query,
        };
    }

    public function state(): string
    {
        $today = self::today();

        return match (true) {
            $this->ends_on->format('Y-m-d') < $today => 'ended',
            $this->starts_on->format('Y-m-d') > $today => 'planned',
            default => 'showing',
        };
    }
}
