<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use Carbon\CarbonImmutable;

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

        $since = CarbonImmutable::today()->subDays(self::VISIBLE_DAYS_AFTER_END)->toDateString();

        $candidates = ExamCandidate::query()
            ->whereRaw('lower(student_code) = ?', [$code])
            ->when(
                $only,
                fn ($q) => $q->where('exam_period_id', $only->id),
                fn ($q) => $q->whereHas('period', fn ($p) => $p
                    ->whereIn('status', [ExamPeriod::STATUS_LOCKED, ExamPeriod::STATUS_CLOSED])
                    ->whereDate('end_date', '>=', $since)),
            )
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
