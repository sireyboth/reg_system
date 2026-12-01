<?php

namespace App\Models;

class DegreeType extends LookupModel
{
    protected function casts(): array
    {
        return parent::casts() + ['duration_years' => 'integer'];
    }
}
