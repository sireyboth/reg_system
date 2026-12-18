<?php

namespace App\Services\Grading;

use App\Models\CurriculumSubject;
use App\Models\GradeScale;
use App\Models\Student;
use App\Models\StudentSubjectResult;
use Illuminate\Support\Collection;
use InvalidArgumentException;

/**
 * Every grading rule lives here: score -> letter / grade point, special codes, which attempt counts,
 * credits completed, GPA, and the scored_through / paid_through values. Controllers, importers and the
 * student page only call this class, so a rule change is made in one place.
 *
 * Rules (from the registrar):
 *  - A score takes the grade_scale row with the highest min_score <= score. Passed = D or better.
 *  - Special codes (R, S, U, W, WF, AUD, I, IP, WP, TR) are typed instead of a score. They have no grade
 *    point and are left out of GPA and out of credits completed.
 *  - Only the LATEST attempt of a subject counts; earlier attempts stay as history.
 */
class GradingService
{
    /** @var Collection<int, GradeScale>|null scale rows, highest min_score first */
    private ?Collection $scale = null;

    // ---- Score -> letter ------------------------------------------------------------------------

    /** @return Collection<int, GradeScale> */
    public function scale(): Collection
    {
        return $this->scale ??= GradeScale::query()->orderByDesc('min_score')->get();
    }

    /** The scale row for a score of 0-100 (decimals allowed). */
    public function gradeFor(float|int|string $score): GradeScale
    {
        $score = round((float) $score, 2);
        if ($score < 0 || $score > 100) {
            throw new InvalidArgumentException('A score must be between 0 and 100.');
        }

        return $this->scale()->first(fn (GradeScale $row) => $score >= $row->min_score);
    }

    public function isPassingScore(float|int|string $score): bool
    {
        return round((float) $score, 2) >= config('students.grading.pass_score');
    }

    /** @return list<string> */
    public function specialCodes(): array
    {
        return config('students.grading.special_codes');
    }

    /**
     * What to store for a typed score or special code: score, special_code, letter, grade_point.
     * Exactly one of the two must be given.
     *
     * @return array{score: ?float, special_code: ?string, letter: ?string, grade_point: ?float}
     */
    public function result(float|int|string|null $score, ?string $code): array
    {
        $code = $code === null || trim($code) === '' ? null : strtoupper(trim($code));
        $hasScore = $score !== null && $score !== '';

        if ($hasScore === ($code !== null)) {
            throw new InvalidArgumentException('Enter either a score or a special code.');
        }
        if ($code !== null) {
            if (! in_array($code, $this->specialCodes(), true)) {
                throw new InvalidArgumentException("Unknown special code {$code}.");
            }

            return ['score' => null, 'special_code' => $code, 'letter' => $code, 'grade_point' => null];
        }

        $grade = $this->gradeFor($score);

        return ['score' => round((float) $score, 2), 'special_code' => null, 'letter' => $grade->letter, 'grade_point' => $grade->grade_point];
    }

    // ---- What one result means --------------------------------------------------------------------

    /** passed (D or better) / failed (F, R, U, WF) / satisfied (S, TR) / open (IP, WP, W, I) / other (AUD) */
    public function status(?StudentSubjectResult $result): string
    {
        return $result ? $this->statusFor($result->score, $result->special_code) : 'none';
    }

    /** Same meaning for plain values (a typed score or special code), so the Certificates page shares the rules. */
    public function statusFor(float|int|string|null $score, ?string $code): string
    {
        if ($score !== null && $score !== '') {
            return $this->isPassingScore($score) ? 'passed' : 'failed';
        }
        if ($code === null || $code === '') {
            return 'none';
        }

        return match (true) {
            in_array($code, config('students.grading.failed_codes'), true) => 'failed',
            in_array($code, config('students.grading.satisfied_codes'), true) => 'satisfied',
            in_array($code, config('students.grading.non_blocking_codes'), true) => 'open',
            default => 'other',
        };
    }

    /** A retake is only offered after a failed attempt. */
    public function canRetake(?StudentSubjectResult $latest): bool
    {
        return $this->status($latest) === 'failed';
    }

    /** Credits a result is worth: the subject's credits, or the hand-typed credits of a special subject. */
    public function creditsOf(CurriculumSubject $subject, ?StudentSubjectResult $result): float
    {
        return $subject->is_special ? (float) ($result?->credits ?? 0) : (float) $subject->credits;
    }

    // ---- Totals -----------------------------------------------------------------------------------

    /**
     * Totals for a set of subjects with their latest results.
     * GPA = sum(grade_point x credits) / sum(credits) over letter-graded subjects (F counts as 0.00).
     * Credits completed = credits of subjects whose latest result is D or better.
     *
     * @param  iterable<array{subject: CurriculumSubject, result: ?StudentSubjectResult}>  $entries
     * @return array{gpa: ?float, credits_completed: float, credits_graded: float, subjects_entered: int, total_score: float, average_score: ?float}
     */
    public function totals(iterable $entries): array
    {
        $points = $graded = $completed = $scoreSum = 0.0;
        $entered = $scored = 0;

        foreach ($entries as ['subject' => $subject, 'result' => $result]) {
            if (! $result) {
                continue;
            }
            $entered++;
            $credits = $this->creditsOf($subject, $result);

            if ($result->grade_point !== null) {
                $points += $result->grade_point * $credits;
                $graded += $credits;
            }
            if ($result->score !== null) {
                $scoreSum += $result->score;
                $scored++;
            }
            if ($this->status($result) === 'passed') {
                $completed += $credits;
            }
        }

        return [
            'gpa' => $graded > 0 ? round($points / $graded, 2) : null,
            'credits_completed' => round($completed, 2),
            'credits_graded' => round($graded, 2),
            'subjects_entered' => $entered,
            'total_score' => round($scoreSum, 2),
            // Plain average of the typed scores, to compare with the source system's sheet.
            'average_score' => $scored > 0 ? round($scoreSum / $scored, 2) : null,
        ];
    }

    /** Latest attempt of every subject the student has a result for, keyed by subject id. */
    public function latestResults(Student $student): Collection
    {
        return StudentSubjectResult::query()
            ->where('student_id', $student->id)
            ->orderBy('attempt_no')
            ->get()
            ->keyBy('subject_id'); // later attempts overwrite earlier ones
    }

    /** Subjects the student follows (major, degree type, batch range), in display order. */
    public function subjectsFor(Student $student, ?int $semesterNo = null): Collection
    {
        return CurriculumSubject::query()->forStudent($student)
            ->when($semesterNo, fn ($q) => $q->where('semester_no', $semesterNo))
            ->ordered()->get();
    }

    /**
     * Everything the student page shows: per-semester and cumulative totals, scored_through, paid_through.
     *
     * @return array{semesters: list<array>, cumulative: array, scored_through: int, paid_through: int}
     */
    public function summary(Student $student): array
    {
        $subjects = $this->subjectsFor($student);
        $latest = $this->latestResults($student);
        // A result stays counted even if its subject was later deactivated or moved out of the student's batch range.
        $extra = CurriculumSubject::whereIn('id', $latest->keys()->diff($subjects->pluck('id')))->get();
        $entries = $subjects->concat($extra)->map(fn ($s) => ['subject' => $s, 'result' => $latest->get($s->id)]);

        $semesters = $entries->groupBy(fn ($e) => $e['subject']->semester_no)->sortKeys()
            ->map(fn ($group, $no) => ['semester_no' => (int) $no, 'label' => CurriculumSubject::semesterLabel((int) $no)] + $this->totals($group))
            ->values()->all();

        return [
            'semesters' => $semesters,
            'cumulative' => $this->totals($entries),
            'scored_through' => $this->scoredThrough($subjects, $latest),
            'paid_through' => $this->paidThrough($student),
        ];
    }

    /**
     * Highest semester N where every subject of semesters 1..N has a satisfying result, counted in order
     * from Y1S1 (a gap stops the count). IP, WP, W and I do not block. A semester with no subjects
     * set up stops the count: nothing can be said about it yet.
     *
     * @param  Collection<int, CurriculumSubject>  $subjects  the student's subjects
     * @param  Collection<int, StudentSubjectResult>  $latest  latest result per subject id
     */
    public function scoredThrough(Collection $subjects, Collection $latest): int
    {
        $bySemester = $subjects->groupBy('semester_no');
        $through = 0;

        for ($no = 1; $no <= config('students.grading.max_semester_no'); $no++) {
            $group = $bySemester->get($no);
            if (! $group || $group->isEmpty()) {
                break;
            }
            foreach ($group as $subject) {
                if (! in_array($this->status($latest->get($subject->id)), ['passed', 'satisfied', 'open'], true)) {
                    break 2;
                }
            }
            $through = $no;
        }

        return $through;
    }

    /** Highest N where semesters 1..N all have a term record marked paid (hand-copied from the WU system). */
    public function paidThrough(Student $student): int
    {
        $paid = $student->termRecords()->reorder()->get(['year_level', 'semester', 'is_paid'])
            ->groupBy(fn ($r) => ($r->year_level - 1) * config('students.semesters_per_year') + $r->semester)
            ->map(fn ($records) => $records->contains('is_paid', true));

        $through = 0;
        while ($through < config('students.grading.max_semester_no') && $paid->get($through + 1)) {
            $through++;
        }

        return $through;
    }
}
