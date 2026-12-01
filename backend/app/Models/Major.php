<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Relations\BelongsTo;

class Major extends LookupModel
{
    public function faculty(): BelongsTo
    {
        return $this->belongsTo(Faculty::class);
    }
}
