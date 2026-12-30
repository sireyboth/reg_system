<?php

namespace App\Services\Students;

use App\Support\StudentCode;
use Carbon\CarbonImmutable;
use DateTimeInterface;

/**
 * Turns raw spreadsheet cells into clean values. Real sheets mix types in one column:
 * dates as Excel serial numbers or text, phone numbers that lost their leading 0, "N/A"...
 */
class CellValue
{
    private const EMPTY = ['', 'n/a', 'na', '-', '--', 'null', 'none', '#value!', '#n/a', '#ref!'];

    /** Trimmed text with zero-width characters removed and spaces collapsed, or null when blank. */
    public static function text(mixed $value): ?string
    {
        if ($value === null) {
            return null;
        }
        if ($value instanceof DateTimeInterface) {
            return $value->format('Y-m-d');
        }
        if (is_float($value) && floor($value) === $value && abs($value) < 1e15) {
            $value = (int) $value;
        }
        if (is_bool($value)) {
            $value = $value ? '1' : '0';
        }

        $text = str_replace(["\u{200B}", "\u{200C}", "\u{200D}", "\u{FEFF}", "\u{00A0}"], ['', '', '', '', ' '], (string) $value);
        $text = trim(preg_replace('/[ \t]+/u', ' ', $text));

        return in_array(mb_strtolower($text), self::EMPTY, true) ? null : $text;
    }

    /** Phone numbers: numeric cells lose the leading 0, so put it back. */
    public static function phone(mixed $value): ?string
    {
        if (is_int($value) || (is_float($value) && floor($value) === $value)) {
            $digits = (string) (int) $value;

            return str_starts_with($digits, '0') ? $digits : '0'.$digits;
        }

        return self::text($value);
    }

    /** Student ID as text, with the leading 00 Excel removed put back (27844 -> "0027844"). */
    public static function code(mixed $value): ?string
    {
        return StudentCode::normalize(self::text($value));
    }

    public static function date(mixed $value): ?CarbonImmutable
    {
        return self::dateTime($value)?->startOfDay();
    }

    /** Accepts real date cells, Excel serial numbers (46210.33) and common text formats. Null when unreadable. */
    public static function dateTime(mixed $value): ?CarbonImmutable
    {
        if ($value instanceof DateTimeInterface) {
            return CarbonImmutable::instance($value);
        }

        if (is_int($value) || is_float($value) || (is_string($value) && is_numeric(trim($value)))) {
            $serial = (float) $value;
            // Excel serial dates: 1 = 1900-01-01. Anything outside 1900-2100 is not a date.
            if ($serial < 1 || $serial > 73050) {
                return null;
            }
            $seconds = (int) round(($serial - floor($serial)) * 86400);

            return CarbonImmutable::create(1899, 12, 30)->addDays((int) floor($serial))->addSeconds($seconds);
        }

        $text = self::text($value);
        if ($text === null) {
            return null;
        }

        foreach (['Y-m-d H:i:s', 'Y-m-d H:i', 'Y-m-d', 'd-M-Y', 'd-M-y', 'd M Y', 'd F Y', 'd/m/Y', 'd-m-Y', 'd.m.Y'] as $format) {
            try {
                $date = CarbonImmutable::createFromFormat('!'.$format, $text);
            } catch (\Throwable) {
                continue; // Carbon throws when the text does not fit the format
            }
            if ($date && self::looseMatch($date, $format, $text)) {
                return self::plausible($date);
            }
        }

        return null;
    }

    /** I, II, III... or 1, 2, 3 → int. */
    public static function ordinal(mixed $value): ?int
    {
        $text = self::text($value);
        if ($text === null) {
            return null;
        }
        if (ctype_digit($text)) {
            return (int) $text;
        }

        return ['I' => 1, 'II' => 2, 'III' => 3, 'IV' => 4, 'V' => 5, 'VI' => 6][strtoupper($text)] ?? null;
    }

    public static function integer(mixed $value): ?int
    {
        $text = self::text($value);

        return $text !== null && preg_match('/^\d+$/', $text) ? (int) $text : null;
    }

    /** Scholarship discount: 0.15 → "15%", 1 → "100%"; text such as "720$" or "SHIFT" is kept. */
    public static function discount(mixed $value): ?string
    {
        if (is_int($value) || is_float($value)) {
            if ($value > 0 && $value <= 1) {
                return rtrim(rtrim(number_format($value * 100, 2, '.', ''), '0'), '.').'%';
            }

            return self::text($value);
        }

        return self::text($value);
    }

    /** Overall score: numbers keep up to 3 decimals ("77.667"), text ("F") is kept. */
    public static function score(mixed $value): ?string
    {
        if (is_float($value)) {
            return rtrim(rtrim(number_format($value, 3, '.', ''), '0'), '.');
        }

        return self::text($value);
    }

    private static function looseMatch(CarbonImmutable $date, string $format, string $text): bool
    {
        // "31-May-2008" vs "31-May-2008", "1 October 2008" vs "01 October 2008": compare case-insensitively without leading zeros.
        $normalize = fn (string $s) => mb_strtolower(preg_replace('/\b0(\d)/', '$1', $s));

        return $normalize($date->format($format)) === $normalize($text);
    }

    private static function plausible(CarbonImmutable $date): ?CarbonImmutable
    {
        return $date->year >= 1900 && $date->year <= 2100 ? $date : null;
    }
}
