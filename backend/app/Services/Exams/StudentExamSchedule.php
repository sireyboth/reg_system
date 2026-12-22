<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;

/**
 * One student's exam timetable: for every published exam period they are in, each subject with its
 * day, time, room and seat (table) number. Used by the public "find my exam" page, and can be reused
 * by any staff screen that needs the same view of one student.
 *
 * Only published periods are included (status locked or closed): while a period is a draft the
 * schedule can still change, so students must not see it.
 *  - With a period (the per-term link /exam-schedule/{public_code}): only that period.
 *  - Without (the general /exam-schedule page): every published period that has not ended more than
 *    VISIBLE_DAYS_AFTER_END days ago, so old exams do not crowd the page.
 */
class StudentExamSchedule
{
    public const VISIBLE_DAYS_AFTER_END = 30;

    /**
     * @return array{student_code: string, full_name: string, major: ?string, batch: ?string, periods: list<array>}|null
     *               null when the ID is in no published period (or not in the given period).
     */
    public function forStudentCode(string $studentCode, ?ExamPeriod $only = null): ?array
    {
        $code = mb_strtolower(trim($studentCode));
        if ($code === '') {
            return null;
        }

        if ($only && ! $only->isPublished()) {
            return null;
        }

        $candidates = $this->visibleCandidates($only)
            ->whereRaw('lower(student_code) = ?', [$code])
            ->with([
                'period.campus',
                'registrations.subject',
                'registrations.assignment.section.day',
                'registrations.assignment.section.timeSlot',
                'registrations.assignment.section.room',
            ])
            ->get()
            ->sortBy(fn (ExamCandidate $c) => $c->period->start_date)
            ->values();

        if ($candidates->isEmpty()) {
            return null;
        }

        // The most recent import has the most up-to-date name / major.
        $latest = $candidates->last();

        return [
            'student_code' => $latest->student_code,
            'full_name' => $latest->full_name,
            'major' => $latest->major,
            'batch' => $latest->batch,
            'periods' => $candidates->map(fn (ExamCandidate $c) => $this->period($c))->all(),
        ];
    }

    /**
     * Students whose name contains every word typed, in the same periods forStudentCode() would show.
     * One entry per student ID (a student in two periods is listed once). Returns no names at all when
     * more than $limit students match, so the page cannot be used to list every student's name: the
     * student types more of their name instead.
     *
     * The full student ID is never returned here: on a public page anyone can type a classmate's name,
     * and the ID is the sign-in name of the student portals. Each match carries a masked ID for the
     * student to recognise and the real ID for the controller to put in a sealed key.
     *
     * @return array{matches: list<array{student_code: string, masked_code: string, full_name: string, major: ?string, batch: ?string}>, too_many: bool}
     */
    public function searchByName(string $name, ?ExamPeriod $only = null, int $limit = 8): array
    {
        $words = preg_split('/\s+/u', self::normaliseName($name), -1, PREG_SPLIT_NO_EMPTY);
        if ($words === [] || ($only && ! $only->isPublished())) {
            return ['matches' => [], 'too_many' => false];
        }

        // Filtered in PHP, not SQL: names in the import files carry zero-width spaces and double spaces
        // (Khmer typing), and a recent period is a few hundred rows, so this stays cheap.
        $students = [];
        $this->visibleCandidates($only)
            ->join('exam_periods', 'exam_periods.id', '=', 'exam_candidates.exam_period_id')
            ->orderBy('exam_periods.start_date')
            ->get(['exam_candidates.student_code', 'exam_candidates.full_name', 'exam_candidates.major', 'exam_candidates.batch'])
            ->each(function (ExamCandidate $c) use ($words, &$students) {
                $full = self::normaliseName((string) $c->full_name);
                $spaceless = str_replace(' ', '', $full);
                foreach ($words as $word) {
                    if (! str_contains($full, $word) && ! str_contains($spaceless, $word)) {
                        return;
                    }
                }
                // Later periods overwrite earlier ones: the latest import has the current name / major.
                $students[mb_strtolower($c->student_code)] = $c;
            });

        if (count($students) > $limit) {
            return ['matches' => [], 'too_many' => true];
        }

        $matches = array_map(fn (ExamCandidate $c) => [
            'student_code' => $c->student_code,
            'masked_code' => self::maskCode($c->student_code),
            'full_name' => $c->full_name,
            'major' => $c->major,
            'batch' => $c->batch,
        ], array_values($students));
        usort($matches, fn ($a, $b) => strcmp($a['full_name'], $b['full_name']));

        return ['matches' => $matches, 'too_many' => false];
    }

    /** "0022909" -> "••••909": enough for a student to recognise their own ID, not enough to sign in with. */
    public static function maskCode(string $code): string
    {
        $visible = min(3, max(0, mb_strlen($code) - 3));

        return str_repeat('•', mb_strlen($code) - $visible).mb_substr($code, mb_strlen($code) - $visible);
    }

    /** Lower case, zero-width characters removed, one space between words. */
    private static function normaliseName(string $name): string
    {
        $name = preg_replace('/[\x{200B}-\x{200D}\x{FEFF}]/u', '', $name);

        return trim(preg_replace('/\s+/u', ' ', mb_strtolower($name)));
    }

    /** The candidates a student may see: one published period, or every recent published period. */
    private function visibleCandidates(?ExamPeriod $only): Builder
    {
        $since = CarbonImmutable::today()->subDays(self::VISIBLE_DAYS_AFTER_END)->toDateString();

        return ExamCandidate::query()->select('exam_candidates.*')->when(
            $only,
            fn ($q) => $q->where('exam_candidates.exam_period_id', $only->id),
            fn ($q) => $q->whereHas('period', fn ($p) => $p
                ->whereIn('status', [ExamPeriod::STATUS_LOCKED, ExamPeriod::STATUS_CLOSED])
                ->whereDate('end_date', '>=', $since)),
        );
    }

    private function period(ExamCandidate $candidate): array
    {
        $period = $candidate->period;
        $scheduled = [];
        $unscheduled = [];

        foreach ($candidate->registrations as $registration) {
            $assignment = $registration->assignment;
            if ($assignment && $assignment->section) {
                $scheduled[] = $this->exam($registration, $assignment);
            } else {
                $unscheduled[] = [
                    'subject' => $this->subject($registration),
                    // unpaid: pay at the office first; pending: paid but not given a seat yet.
                    'reason' => $registration->is_paid ? 'pending' : 'unpaid',
                ];
            }
        }

        usort($scheduled, fn ($a, $b) => [$a['date'], $a['start_time']] <=> [$b['date'], $b['start_time']]);

        return [
            'id' => $period->id,
            'title' => $period->title,
            'term_title' => $period->term_title,
            'campus' => $period->campus?->name_en,
            'start_date' => $period->start_date->toDateString(),
            'end_date' => $period->end_date->toDateString(),
            'exams' => $scheduled,
            'unscheduled' => $unscheduled,
        ];
    }

    private function exam(ExamRegistration $registration, ExamAssignment $assignment): array
    {
        $section = $assignment->section;

        return [
            'subject' => $this->subject($registration),
            'date' => $section->day->exam_date->toDateString(),
            'start_time' => substr($section->timeSlot->start_time, 0, 5),
            'end_time' => substr($section->timeSlot->end_time, 0, 5),
            'room' => $section->room->code,
            'building' => $section->room->building,
            'seat_no' => $assignment->seat_no,
        ];
    }

    private function subject(ExamRegistration $registration): array
    {
        return [
            'name_en' => $registration->subject?->name_en,
            'name_kh' => $registration->subject?->name_kh,
        ];
    }
}
