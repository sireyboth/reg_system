<?php

namespace App\Services\Attendance;

use Carbon\CarbonImmutable;

/**
 * The date of every class day of a lecturer's sheet. Dates were typed by hand, so some are missing or wrong. The
 * registrar's rule (2027-01-01): a class on Monday is on Monday every next week too, and the year is the term's.
 *
 * Days in the sheet are in order, so the dates must go up. Of all ways to give every day a date, the one that
 * changes the fewest typed dates is taken; a day without a usable date gets the next class day (holidays skipped).
 */
class LecturerSheetDays
{
    /** A day without a usable date is a class that was held only if this share of the students has a mark. */
    private const HELD_SHARE = 0.3;

    private const DROP = 10;

    /**
     * @param  list<array{dates: list<?string>, marked: int}>  $days  the days that have marks, in sheet order
     * @param  array{starts_on: string, ends_on: string, makeup_ends_on: ?string}  $term
     * @param  array<string, mixed>  $holidays  keyed by Y-m-d
     * @return list<array{date: ?string, note: ?string}> date null: refused, `note` says why. Otherwise `note` says what was corrected.
     */
    public function resolve(array $days, int $students, int $weekday, array $term, array $holidays, string $today): array
    {
        $last = min($today, $term['ends_on']);
        $weekly = [];
        for ($d = CarbonImmutable::parse($term['starts_on']); $d->format('Y-m-d') <= $last; $d = $d->addDay()) {
            if ($d->dayOfWeekIso === $weekday && ! isset($holidays[$d->format('Y-m-d')])) {
                $weekly[] = $d->format('Y-m-d');
            }
        }

        $out = $slots = [];
        foreach ($days as $i => $day) {
            $typed = array_values(array_filter($day['dates']));
            $own = array_values(array_unique(array_map(fn ($d) => $this->inTerm($d, $weekday, $term), $typed)));
            $out[$i] = ['date' => null, 'note' => null];
            if (count($own) > 1) {
                $out[$i]['note'] = 'has two different dates ('.implode(' and ', $typed).')';
            } elseif (($own[0] ?? null) !== null && $own[0] > $today) {
                $out[$i]['note'] = "is {$own[0]}, which has not come yet";
            } elseif (($own[0] ?? null) === null && $day['marked'] < self::HELD_SHARE * $students) {
                $out[$i]['note'] = ($typed ? "has a date outside the term ({$typed[0]})" : 'has no date')." and only {$day['marked']} of {$students} students have a mark";
            } else {
                $slots[$i] = ['own' => $own[0] ?? null, 'typed' => $typed[0] ?? null, 'fill' => $day['marked'] >= self::HELD_SHARE * $students];
            }
        }

        foreach ($this->cheapest($slots, $weekly, $weekday) as $i => $date) {
            $typed = $slots[$i]['typed'];
            $out[$i] = match (true) {
                $date === null => ['date' => null, 'note' => $typed ? "has a date that does not fit the days around it ({$typed})" : 'has no date, and there is no free class day for it'],
                $typed === null => ['date' => $date, 'note' => "had no date: {$date}"],
                $typed !== $date => ['date' => $date, 'note' => "{$typed} changed to {$date}"],
                default => ['date' => $date, 'note' => null],
            };
        }

        return $out;
    }

    /** The typed date, with a wrong year or day and month the wrong way round put right; null when it still is not in the term. */
    private function inTerm(string $date, int $weekday, array $term): ?string
    {
        $end = $term['makeup_ends_on'] ?? $term['ends_on'];
        $fits = fn (string $d) => $d >= $term['starts_on'] && $d <= $end;
        if ($fits($date)) {
            return $date;
        }
        [, $month, $day] = explode('-', $date);
        foreach (array_unique([substr($term['starts_on'], 0, 4), substr($end, 0, 4)]) as $year) {
            if ($fits("{$year}-{$month}-{$day}")) {
                return "{$year}-{$month}-{$day}";
            }
            $swapped = "{$year}-{$day}-{$month}";
            if ((int) $day <= 12 && $fits($swapped) && CarbonImmutable::parse($swapped)->dayOfWeekIso === $weekday) {
                return $swapped;
            }
        }

        return null;
    }

    /**
     * Goes through the days once, keeping for every possible last date the cheapest way to get there.
     *
     * @return array<int, ?string> day => date
     */
    private function cheapest(array $slots, array $weekly, int $weekday): array
    {
        $states = ['' => [0.0, []]]; // last date used => [cost, dates so far]
        $left = count($slots);
        foreach ($slots as $i => $slot) {
            $next = [];
            $keep = function (string $last, float $cost, array $dates) use (&$next): void {
                if (! isset($next[$last]) || $cost < $next[$last][0]) {
                    $next[$last] = [$cost, $dates];
                }
            };
            foreach ($states as $last => [$cost, $dates]) {
                $last = (string) $last;
                if ($slot['own'] !== null && $slot['own'] > $last) {
                    $off = CarbonImmutable::parse($slot['own'])->dayOfWeekIso !== $weekday ? 0.3 : 0;
                    $keep($slot['own'], $cost + $off, $dates + [$i => $slot['own']]);
                }
                if ($slot['fill']) {
                    $skipped = 0;
                    foreach ($weekly as $date) {
                        if ($date > $last) {
                            // The next week first. Of two days with the same date, the later one is the mistake.
                            $keep($date, $cost + 1 + 0.01 * $skipped++ + 0.001 * $left, $dates + [$i => $date]);
                        }
                    }
                }
                $keep($last, $cost + self::DROP, $dates + [$i => null]);
            }
            $states = $next;
            $left--;
        }
        usort($states, fn ($a, $b) => $a[0] <=> $b[0]);

        return $states[0][1];
    }
}
