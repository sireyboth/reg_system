<?php

namespace App\Services\Attendance;

/**
 * The registrar's rules for one student in one class: absences, the alert they lead to, and the
 * attendance score out of 10. All numbers are in config/attendance.php.
 */
class AbsenceRules
{
    /** @param  array<string, int>  $totals  status => count */
    public static function absences(array $totals): int
    {
        return array_sum(array_map(fn ($s) => (int) ($totals[$s] ?? 0), (array) config('attendance.absence_statuses')));
    }

    /**
     * (P + L + 0.5 E - U - 1 for every 3 L) / the student's marks x 10, from 0 to 10. Only sessions with a
     * mark count, so a student who joined late is not punished for the sessions before. Null before the first mark.
     *
     * @param  array<string, int>  $totals  status => count of marks
     */
    public static function score(array $totals): ?float
    {
        $marks = array_sum($totals);
        if ($marks <= 0) {
            return null;
        }

        return round(max(0, min(1, self::points($totals) / $marks)) * (float) config('attendance.score.max'), 2);
    }

    /**
     * P + L + 0.5 E - U - 1 for every 3 L. A student present at all 30 sessions of a semester has 30 points, which
     * is the full attendance score.
     *
     * @param  array<string, int>  $totals
     */
    public static function points(array $totals): float
    {
        $rule = (array) config('attendance.score');
        $points = 0.0;
        foreach ($totals as $status => $n) {
            $points += (float) ($rule['weights'][$status] ?? 0) * $n;
        }

        return $points - intdiv((int) ($totals['late'] ?? 0), max(1, (int) $rule['late_group'])) * (float) $rule['late_group_penalty'];
    }

    /** @return array{key: string, en: string, kh: string, from: int}|null */
    public static function alert(int $absences): ?array
    {
        $reached = null;
        foreach ((array) config('attendance.absence_rules') as $rule) {
            if ($absences >= (int) $rule['from']) {
                $reached = $rule;
            }
        }

        return $reached;
    }

    /** Every status with its count, 0 when there is none. @return array<string, int> */
    public static function totals(iterable $counts): array
    {
        $counts = collect($counts);

        return collect(array_keys(config('attendance.statuses')))->mapWithKeys(fn ($s) => [$s => (int) ($counts[$s] ?? 0)])->all();
    }
}
