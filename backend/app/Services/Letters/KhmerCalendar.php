<?php

namespace App\Services\Letters;

use Asorasoft\Chhankitek\Chhankitek;
use Carbon\CarbonImmutable;

/**
 * Khmer wording of dates for printed letters: Khmer digits, Khmer month names and the Khmer lunar (Buddhist Era) date.
 * The lunar date is worked out by the chhankitek library; this class only formats what it returns.
 */
class KhmerCalendar
{
    private const DIGITS = ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'];

    private const MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];

    private const EN_MONTHS = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

    /** "1280" -> "១២៨០" */
    public static function digits(string|int|float|null $value): string
    {
        return strtr((string) $value, array_combine(range(0, 9), self::DIGITS) ?: []);
    }

    /** "2026-10-17" -> "ថ្ងៃទី១៧ ខែតុលា ឆ្នាំ២០២៦" */
    public static function longDate(string $iso): string
    {
        $d = CarbonImmutable::parse($iso);

        return 'ថ្ងៃទី'.self::digits($d->day).' ខែ'.self::MONTHS[$d->month - 1].' ឆ្នាំ'.self::digits($d->year);
    }

    /** "2003-03-30" -> "March 30, 2003" (built by hand: no locale or time zone can change the day). */
    public static function englishDate(string $iso): string
    {
        $d = CarbonImmutable::parse($iso);

        return self::EN_MONTHS[$d->month - 1].' '.$d->day.', '.$d->year;
    }

    /** "2026-10-17" -> "ថ្ងៃសៅរ៍ ៦កើត ខែអស្សុជ ឆ្នាំមមី អដ្ឋស័ក ព.ស.២៥៧០" */
    public static function lunarDate(string $iso): string
    {
        $lunar = (new Chhankitek(CarbonImmutable::parse($iso)))->formatKhmerDate;
        // The library writes "៦ កើត"; the letter writes "៦កើត".
        $day = str_replace(' ', '', $lunar->getLunarDay());

        return "ថ្ងៃ{$lunar->getDayOfWeek()} {$day} ខែ{$lunar->getLunarMonth()} ឆ្នាំ{$lunar->getLunarZodiac()} {$lunar->getLunarEra()} ព.ស.{$lunar->getLunarYear()}";
    }
}
