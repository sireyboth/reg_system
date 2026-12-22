<?php

namespace App\Services\Certificates;

use App\Models\CertificateRecord;
use App\Models\CurriculumSubject;
use App\Services\Grading\GradingService;

/**
 * Every calculated number of the Certificates page: letter and grade point of a row, semester and cumulative GPA,
 * credits completed, paid_through and scored_through. The grade scale, pass mark and special codes come from
 * GradingService / config('students.grading'), the same rules the rest of the system uses.
 *
 * Works on plain arrays so the unsaved form (preview) and the saved record go through the same code. A "row" is the
 * LATEST attempt of a subject slot: ['semester_no', 'credits', 'score', 'special_code'].
 */
class CertificateScores
{
    public function __construct(private GradingService $grading) {}

    /** Number of semesters a record can have: 4 for Associate, 8 for Bachelor (8 while the degree is not set). */
    public function maxSemester(?string $degree): int
    {
        $kind = CertificateRecord::degreeKind($degree);

        return $kind ? config("students.certificates.degrees.{$kind}.semesters") : config('students.grading.max_semester_no');
    }

    /**
     * What to store for a typed score or special code: score, special_code, letter, grade_point.
     *
     * @return array{score: ?float, special_code: ?string, letter: ?string, grade_point: ?float}
     */
    public function resultOf(mixed $score, ?string $code): array
    {
        $code = $code === null || trim($code) === '' ? null : strtoupper(trim($code));
        if (($score === null || $score === '') && $code === null) {
            return ['score' => null, 'special_code' => null, 'letter' => null, 'grade_point' => null];
        }

        return $this->grading->result($score, $code);
    }

    /**
     * The scale and pass mark for the browser, so the score form can show letter and grade point while typing
     * without a second copy of the rules. The server still calculates what is stored.
     *
     * @return array{scale: list<array{min_score: float, letter: string, grade_point: float}>, pass_score: int|float}
     */
    public function gradeScale(): array
    {
        return [
            'scale' => $this->grading->scale()->map(fn ($row) => [
                'min_score' => $row->min_score, 'letter' => $row->letter, 'grade_point' => $row->grade_point,
            ])->values()->all(),
            'pass_score' => config('students.grading.pass_score'),
        ];
    }

    /** passed / failed / satisfied / open / other / none (see GradingService::statusFor). */
    public function status(array $row): string
    {
        return $this->grading->statusFor($row['score'] ?? null, $row['special_code'] ?? null);
    }

    /**
     * @param  array<int, list<array>>  $rowsBySemester  semester_no => latest rows
     * @param  list<int>  $transferredSemesters  semesters done at another school: they have no rows here, so they are
     *                                           counted as complete instead of stopping the count at a gap
     * @return array{semesters: array<int, array>, cumulative: array, scored_through: int, passed_through: int}
     */
    public function summarize(array $rowsBySemester, array $transferredSemesters = []): array
    {
        $max = config('students.grading.max_semester_no');
        $semesters = [];
        $all = [];
        $scored = $passed = 0;
        $scoredOpen = $passedOpen = true;

        for ($no = 1; $no <= $max; $no++) {
            $rows = $rowsBySemester[$no] ?? [];
            $semesters[$no] = ['semester_no' => $no, 'label' => CurriculumSubject::semesterLabel($no), ...$this->totals($rows)];
            array_push($all, ...$rows);

            // A semester with no rows counts as not complete, and a gap stops the count.
            $statuses = array_map(fn ($r) => $this->status($r), $rows);
            $transferred = in_array($no, $transferredSemesters, true);
            $scoredOpen = $scoredOpen && ($transferred || $rows !== []) && ! array_diff($statuses, ['passed', 'satisfied', 'open']);
            $passedOpen = $passedOpen && ($transferred || $rows !== []) && ! array_diff($statuses, ['passed', 'satisfied']);
            if ($scoredOpen) {
                $scored = $no;
            }
            if ($passedOpen) {
                $passed = $no;
            }
        }

        return [
            'semesters' => $semesters,
            'cumulative' => $this->totals($all),
            // IP, WP, W and I do not hold a semester back here...
            'scored_through' => $scored,
            // ...but a professional certificate needs every grade finished, so it uses this stricter count.
            'passed_through' => $passed,
        ];
    }

    /**
     * GPA = sum(grade point x credits) / sum(credits) over letter-graded rows (F counts as 0.00, special codes are
     * left out), 2 decimals. Credits completed = credits of rows with D or better.
     *
     * @param  list<array>  $rows
     * @return array{gpa: ?float, credits_completed: float, credits_graded: float, rows: int}
     */
    public function totals(array $rows): array
    {
        $points = $graded = $completed = 0.0;
        foreach ($rows as $row) {
            $credits = (float) ($row['credits'] ?? 0);
            if (($row['score'] ?? null) !== null) {
                $points += $this->grading->gradeFor($row['score'])->grade_point * $credits;
                $graded += $credits;
                if ($this->status($row) === 'passed') {
                    $completed += $credits;
                }
            }
        }

        return [
            'gpa' => $graded > 0 ? round($points / $graded, 2) : null,
            'credits_completed' => round($completed, 2),
            'credits_graded' => round($graded, 2),
            'rows' => count($rows),
        ];
    }

    /** Highest N where semesters 1..N are all ticked (a gap stops the count). */
    public function paidThrough(?array $paidSemesters): int
    {
        $paid = array_flip(array_map('intval', $paidSemesters ?? []));
        $through = 0;
        while ($through < config('students.grading.max_semester_no') && isset($paid[$through + 1])) {
            $through++;
        }

        return $through;
    }
}
