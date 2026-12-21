<?php

namespace App\Models;

/**
 * Editable select-list values, grouped by `type` (see config/students.php option_types).
 * `is_one_time` only means something for letter types: a document issued once per certificate record (see LetterRules).
 */
class LookupOption extends LookupModel
{
    protected function casts(): array
    {
        return [...parent::casts(), 'is_one_time' => 'boolean'];
    }
}
