<?php

namespace App\Models;

class Intake extends LookupModel
{
    protected function casts(): array
    {
        return parent::casts() + ['start_date' => 'date'];
    }
}
