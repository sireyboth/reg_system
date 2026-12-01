<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class ClassGroup extends LookupModel
{
    protected function casts(): array
    {
        return parent::casts() + ['year_level' => 'integer'];
    }

    public function major(): BelongsTo
    {
        return $this->belongsTo(Major::class);
    }

    public function shift(): BelongsTo
    {
        return $this->belongsTo(Shift::class);
    }

    public function campus(): BelongsTo
    {
        return $this->belongsTo(Campus::class);
    }
}
