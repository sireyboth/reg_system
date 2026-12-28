<?php

namespace App\Models\Awp;

use App\Models\Concerns\RecordsActivity;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Model;

/** One row of the annual work plan: a heading (1, 1.2) or an activity (1.2.3). */
class AwpActivity extends Model
{
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected static function booted(): void
    {
        static::saving(function (self $a) {
            $a->due_date = $a->start_date && $a->duration_days !== null
                ? CarbonImmutable::parse($a->start_date)->addDays($a->duration_days)->toDateString()
                : null;
        });
    }

    protected function casts(): array
    {
        return ['year' => 'integer', 'unit' => 'integer', 'duration_days' => 'integer'];
    }

    public function isCounted(): bool
    {
        return substr_count($this->wbs, '.') + 1 >= (int) config('awp.counted_depth');
    }
}
