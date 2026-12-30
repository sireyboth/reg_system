<?php

namespace App\Models\Awp;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;

/** The focal person of a unit of the work plan. */
class AwpFocal extends Model
{
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['unit' => 'integer', 'user_id' => 'integer'];
    }
}
