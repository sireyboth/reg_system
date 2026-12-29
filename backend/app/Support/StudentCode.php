<?php

namespace App\Support;

/**
 * The one rule for a student ID that lost its leading zeros: people type 26712 and Excel drops the 00 of
 * 0026712. Digits only and 5 or 6 long = filled up to 7. Anything else is kept: old IDs with letters
 * (B17-0029) are real, and fewer digits are more likely a typing mistake than a missing 00.
 *
 * Typed IDs go through the PadStudentCode middleware, Excel cells through CellValue::code().
 */
class StudentCode
{
    public const LENGTH = 7;

    private const SHORTEST = 5;

    public const TOO_SHORT = 'This student ID is too short. Check it: an ID has 7 digits, for example 0026712.';

    public static function normalize(?string $code): ?string
    {
        if ($code === null) {
            return null;
        }
        $code = trim($code);

        return ctype_digit($code) && strlen($code) >= self::SHORTEST ? str_pad($code, self::LENGTH, '0', STR_PAD_LEFT) : $code;
    }

    /** For a new student: only digits, but too few to be an ID. */
    public static function isTooShort(string $code): bool
    {
        return ctype_digit($code) && strlen($code) < self::SHORTEST;
    }
}
