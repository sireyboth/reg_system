<?php

namespace App\Services\Attendance;

use RuntimeException;

/**
 * A scan or sign-in the student cannot do, with the message in English and Khmer. The public controller
 * picks the student's language (SpeaksStudentLanguage); `reason` lets the page show the right help.
 */
class AttendanceRefused extends RuntimeException
{
    public function __construct(public readonly string $reason, public readonly string $en, public readonly string $km, public readonly int $status = 422)
    {
        parent::__construct($en);
    }
}
