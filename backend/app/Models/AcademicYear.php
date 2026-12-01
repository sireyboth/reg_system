<?php

namespace App\Models;

class AcademicYear extends LookupModel
{
    protected function casts(): array
    {
        return parent::casts() + ['start_date' => 'date', 'end_date' => 'date', 'is_current' => 'boolean'];
    }
}
