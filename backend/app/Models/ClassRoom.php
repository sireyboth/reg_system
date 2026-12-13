<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;

/** The room a major (and student group) of one batch studies in, per campus and shift. See the class_rooms migration. */
class ClassRoom extends Model
{
    protected $fillable = ['campus_id', 'batch_id', 'shift_id', 'major_id', 'class_group_id', 'room'];

    protected function casts(): array
    {
        return [
            'campus_id' => 'integer',
            'batch_id' => 'integer',
            'shift_id' => 'integer',
            'major_id' => 'integer',
            'class_group_id' => 'integer',
        ];
    }
}
