<?php

namespace App\Services\Exams;

use Carbon\CarbonImmutable;

/**
 * Khmer lunar calendar (ចន្ទគតិ) for the roster header, e.g.
 * "ថ្ងៃសៅរ៍ ៧រោច ខែភទ្របទ ឆ្នាំមមី អដ្ឋស័ក ពុទ្ធសករាជ ២៥៧០" and "ត្រូវនឹងថ្ងៃទី៣ ខែតុលា ឆ្នាំ២០២៦".
 *
 * Follows the traditional Chhankitek rules (Bodithey / Avoman leap calculation), counting lunar
 * months from a known epoch: 1 January 1900 = ១កើត ខែបុស្ស. The registrar can still correct the
 * text per exam day, since leap decisions are occasionally announced differently.
 */
class KhmerCalendar
{
    // Lunar month indexes.
    private const MIGASIR = 0;

    private const BOS = 1;

    private const PISAKH = 5;

    private const JES = 6;

    private const ASAT = 7;

    private const SRAPN = 8;

    private const KADEUK = 11;

    private const PATHAMASAT = 12;

    private const TUTIYASAT = 13;

    private const MONTHS = ['មិគសិរ', 'បុស្ស', 'មាឃ', 'ផល្គុន', 'ចេត្រ', 'ពិសាខ', 'ជេស្ឋ', 'អាសាឍ', 'ស្រាពណ៍', 'ភទ្របទ', 'អស្សុជ', 'កត្តិក', 'បឋមាសាឍ', 'ទុតិយាសាឍ'];

    private const ANIMALS = ['ជូត', 'ឆ្លូវ', 'ខាល', 'ថោះ', 'រោង', 'ម្សាញ់', 'មមី', 'មមែ', 'វក', 'រកា', 'ច', 'កុរ'];

    private const SAKS = ['សំរឹទ្ធិស័ក', 'ឯកស័ក', 'ទោស័ក', 'ត្រីស័ក', 'ចត្វាស័ក', 'បញ្ចស័ក', 'ឆស័ក', 'សប្តស័ក', 'អដ្ឋស័ក', 'នព្វស័ក'];

    private const WEEKDAYS = ['អាទិត្យ', 'ច័ន្ទ', 'អង្គារ', 'ពុធ', 'ព្រហស្បតិ៍', 'សុក្រ', 'សៅរ៍'];

    private const SOLAR_MONTHS = ['មករា', 'កុម្ភៈ', 'មីនា', 'មេសា', 'ឧសភា', 'មិថុនា', 'កក្កដា', 'សីហា', 'កញ្ញា', 'តុលា', 'វិច្ឆិកា', 'ធ្នូ'];

    /** "ថ្ងៃសៅរ៍ ៧រោច ខែភទ្របទ ឆ្នាំមមី អដ្ឋស័ក ពុទ្ធសករាជ ២៥៧០" */
    public function lunarText(CarbonImmutable|string $date): string
    {
        $date = $this->date($date);
        ['day' => $day, 'month' => $month] = $this->lunarDate($date);

        $dayText = $day <= 15 ? self::digits($day).'កើត' : self::digits($day - 15).'រោច';

        return sprintf(
            'ថ្ងៃ%s %s ខែ%s ឆ្នាំ%s %s ពុទ្ធសករាជ %s',
            self::WEEKDAYS[$date->dayOfWeek],
            $dayText,
            self::MONTHS[$month],
            self::ANIMALS[$this->animalIndex($date)],
            self::SAKS[$this->jolakSakaraj($date) % 10],
            self::digits($this->buddhistYear($date)),
        );
    }

    /** "ត្រូវនឹងថ្ងៃទី៣ ខែតុលា ឆ្នាំ២០២៦" */
    public function solarText(CarbonImmutable|string $date): string
    {
        $date = $this->date($date);

        return 'ត្រូវនឹងថ្ងៃទី'.self::digits($date->day).' ខែ'.self::SOLAR_MONTHS[$date->month - 1].' ឆ្នាំ'.self::digits($date->year);
    }

    /** Arabic digits to Khmer digits. */
    public static function digits(int|string $value): string
    {
        return strtr((string) $value, ['0' => '០', '1' => '១', '2' => '២', '3' => '៣', '4' => '៤', '5' => '៥', '6' => '៦', '7' => '៧', '8' => '៨', '9' => '៩']);
    }

    /**
     * Lunar day (1..30, 1-15 កើត, 16-30 រោច) and month index.
     *
     * @return array{day: int, month: int}
     */
    public function lunarDate(CarbonImmutable $target): array
    {
        $epoch = CarbonImmutable::create(1900, 1, 1);
        $month = self::BOS;

        // Jump whole lunar years.
        while (true) {
            $length = $this->daysInLunarYear($this->beYear($epoch->addYear()));
            if ($epoch->diffInDays($target, false) <= $length) {
                break;
            }
            $epoch = $epoch->addDays($length);
        }

        // Then whole lunar months.
        while (true) {
            $length = $this->daysInLunarMonth($month, $this->beYear($epoch));
            if ($epoch->diffInDays($target, false) <= $length) {
                break;
            }
            $epoch = $epoch->addDays($length);
            $month = $this->nextMonth($month, $this->beYear($epoch));
        }

        $day = (int) $epoch->diffInDays($target, false);
        $length = $this->daysInLunarMonth($month, $this->beYear($target));
        if ($day >= $length) {
            $day %= $length;
            $month = $this->nextMonth($month, $this->beYear($epoch));
        }

        return ['day' => $day + 1, 'month' => $month];
    }

    /** Buddhist Era year: changes on Visakha Bochea (15 កើត ខែពិសាខ). */
    public function buddhistYear(CarbonImmutable $date): int
    {
        $visak = $this->visakhaBochea($date->year);

        return $date->gt($visak) ? $date->year + 544 : $date->year + 543;
    }

    public function visakhaBochea(int $year): CarbonImmutable
    {
        $day = CarbonImmutable::create($year, 4, 1);
        for ($i = 0; $i < 70; $i++) {
            $lunar = $this->lunarDate($day);
            if ($lunar['month'] === self::PISAKH && $lunar['day'] === 15) {
                return $day;
            }
            $day = $day->addDay();
        }

        return CarbonImmutable::create($year, 5, 15);
    }

    // ---- Chhankitek rules -----------------------------------------------------------------------

    private function aharkun(int $be): int
    {
        return intdiv($be * 292207 + 499, 800) + 4;
    }

    private function kromthupul(int $be): int
    {
        return 800 - (($be * 292207 + 499) % 800);
    }

    private function avoman(int $be): int
    {
        return (11 * $this->aharkun($be) + 25) % 692;
    }

    private function bodithey(int $be): int
    {
        $ahk = $this->aharkun($be);
        $avml = intdiv(11 * $ahk + 25, 692);

        return ($avml + $ahk + 29) % 30;
    }

    private function isSolarLeap(int $be): bool
    {
        return $this->kromthupul($be) <= 207;
    }

    /** 0 regular, 1 leap month, 2 leap day, 3 both. */
    private function boditheyLeap(int $be): int
    {
        $avoman = $this->avoman($be);
        $bodithey = $this->bodithey($be);

        $leapMonth = $bodithey >= 25 || $bodithey <= 5;
        $leapDay = $this->isSolarLeap($be)
            ? $avoman <= 126
            : $avoman <= 137 && $this->avoman($be + 1) !== 0;

        // 25 followed by 5: the 25 year is not a leap-month year. 24 followed by 6: it is.
        if ($bodithey === 25 && $this->bodithey($be + 1) === 5) {
            $leapMonth = false;
        }
        if ($bodithey === 24 && $this->bodithey($be + 1) === 6) {
            $leapMonth = true;
        }

        return match (true) {
            $leapMonth && $leapDay => 3,
            $leapMonth => 1,
            $leapDay => 2,
            default => 0,
        };
    }

    /** 0 regular, 1 leap month, 2 leap day (a year never has both: the leap day moves to the next year). */
    private function protetinLeap(int $be): int
    {
        $leap = $this->boditheyLeap($be);
        if ($leap === 3) {
            return 1;
        }
        if ($leap === 1 || $leap === 2) {
            return $leap;
        }

        return $this->boditheyLeap($be - 1) === 3 ? 2 : 0;
    }

    private function daysInLunarMonth(int $month, int $be): int
    {
        if ($month === self::JES && $this->protetinLeap($be) === 2) {
            return 30;
        }
        if ($month === self::PATHAMASAT || $month === self::TUTIYASAT) {
            return 30;
        }

        return $month % 2 === 0 ? 29 : 30;
    }

    private function daysInLunarYear(int $be): int
    {
        return match ($this->protetinLeap($be)) {
            1 => 384,
            2 => 355,
            default => 354,
        };
    }

    private function nextMonth(int $month, int $be): int
    {
        return match ($month) {
            self::JES => $this->protetinLeap($be) === 1 ? self::PATHAMASAT : self::ASAT,
            self::PATHAMASAT => self::TUTIYASAT,
            self::TUTIYASAT => self::SRAPN,
            self::KADEUK => self::MIGASIR,
            default => $month + 1,
        };
    }

    /** Approximate BE year used while walking the calendar (the year turns around May). */
    private function beYear(CarbonImmutable $date): int
    {
        return $date->month <= 4 ? $date->year + 543 : $date->year + 544;
    }

    // ---- Animal year and Sak: both turn at Khmer New Year (mid April) ------------------------------

    private function solarYearForNewYear(CarbonImmutable $date): int
    {
        return $date->lt(CarbonImmutable::create($date->year, 4, 14)) ? $date->year - 1 : $date->year;
    }

    private function animalIndex(CarbonImmutable $date): int
    {
        return (($this->solarYearForNewYear($date) - 2020) % 12 + 12) % 12;
    }

    private function jolakSakaraj(CarbonImmutable $date): int
    {
        return $this->solarYearForNewYear($date) - 638;
    }

    private function date(CarbonImmutable|string $date): CarbonImmutable
    {
        return ($date instanceof CarbonImmutable ? $date : CarbonImmutable::parse($date))->startOfDay();
    }
}
