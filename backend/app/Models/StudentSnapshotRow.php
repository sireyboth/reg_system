<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** One registration in a monthly snapshot. Written in bulk, never edited. */
class StudentSnapshotRow extends Model
{
    public $timestamps = false;

    protected $guarded = ['id'];

    protected function casts(): array
    {
        return ['is_paid' => 'boolean', 'is_absent' => 'boolean', 'is_transfer' => 'boolean'];
    }
}
