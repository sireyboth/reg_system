<?php

namespace App\Http\Middleware;

use App\Support\StudentCode;
use Illuminate\Foundation\Http\Middleware\TransformsRequest;

/**
 * Gives a typed student ID its missing 00 (see StudentCode) in every request that has a student_code field:
 * student form, exams, certificates, check-in, sign-in, photo portal. Global, so it runs before the rate
 * limits: 26712 and 0026712 count as the same student there too.
 */
class PadStudentCode extends TransformsRequest
{
    protected function transform($key, $value)
    {
        return $key === 'student_code' && is_string($value) ? StudentCode::normalize($value) : $value;
    }
}
