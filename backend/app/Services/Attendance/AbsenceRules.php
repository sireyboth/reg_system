<?php

namespace App\Services\Attendance;

/**
 * The registrar's absence rules for one class (config attendance.absence_rules): Excused + Unexcused
 * are added up (Late does not count), and the highest rule reached is the student's alert:
 * 6 = warning, 13 = 2nd supplementary exam, 16 = retake the course.
 */
class AbsenceRules
{
    /** @param  array<string, int>  $totals  status => count */
    public static function absences(array $totals): int
    {
        return array_sum(array_map(fn ($s) => (int) ($totals[$s] ?? 0), (array) config('attendance.absence_statuses')));
    }

    /**
     * "Total Score" of the registrar's sheet: the marks' weights (config attendance.score.weights) out of
     * every period the class has held, scaled to the maximum (10). 0 when nothing was held yet.
     *
     * @param  array<string, int>  $totals  status => count of period marks
     */
    public static function score(array $totals, int $periodsHeld): float
    {
        if ($periodsHeld <= 0) {
            return 0.0;
        }
        $weights = (array) config('attendance.score.weights');
        $points = array_sum(array_map(fn ($status, $n) => ((float) ($weights[$status] ?? 0)) * $n, array_keys($totals), $totals));

        return round($points / $periodsHeld * (float) config('attendance.score.max', 10), 2);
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
}
