<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamDay;
use App\Models\Exam\ExamLecturerPayRate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSection;
use App\Models\Exam\ExamTimeSlot;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Border;
use OpenSpout\Common\Entity\Style\BorderPart;
use OpenSpout\Common\Entity\Style\CellAlignment;
use OpenSpout\Common\Entity\Style\CellVerticalAlignment;
use OpenSpout\Common\Entity\Style\Color;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Options\PageMargin;
use OpenSpout\Writer\XLSX\Options\PageOrientation;
use OpenSpout\Writer\XLSX\Options\PageSetup;
use OpenSpout\Writer\XLSX\Options\PaperSize;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;

/**
 * Read models for the exam screens: the scheduling board, the schedule lists used for printing and
 * Excel, attendance sheets and the Roster of Examination Graders.
 * Lists are sorted Subject A-Z, then Lecturer A-Z (then date, time, room, seat).
 */
class ExamReports
{
    public function __construct(private ExamScheduler $scheduler, private KhmerCalendar $calendar) {}

    public function board(ExamPeriod $period, ?int $dayId): array
    {
        $days = $period->days()->get();
        $day = $dayId ? $days->firstWhere('id', $dayId) : $days->first();
        $slots = $period->timeSlots()->get();

        $sections = $day
            ? ExamSection::where('exam_day_id', $day->id)->with(['subject', 'lecturer'])->withCount('assignments')->get()
            : collect();
        $usedRoomIds = $sections->pluck('exam_room_id')->unique()->all();
        // This campus's active rooms, plus any room that already holds an exam of this period on that day.
        $rooms = ExamRoom::query()
            ->where(fn ($q) => $q->where(fn ($q) => $q->forPeriod($period)->where('is_active', true))->orWhereIn('id', $usedRoomIds))
            ->ordered()->get();

        $cells = [];
        foreach ($slots as $slot) {
            foreach ($rooms as $room) {
                $here = $sections->where('exam_time_slot_id', $slot->id)->where('exam_room_id', $room->id)
                    ->sortBy(fn ($s) => $this->subjectLecturerKey($s->subject->name_en, $s->lecturer?->name_en));
                $cells[] = [
                    'slot_id' => $slot->id,
                    'room_id' => $room->id,
                    'used' => (int) $here->sum('assignments_count'),
                    'sections' => $here->map(fn (ExamSection $s) => [
                        'id' => $s->id,
                        'subject' => $s->subject->name_en,
                        'lecturer' => $s->lecturer?->name_en,
                        'count' => (int) $s->assignments_count,
                    ])->values(),
                ];
            }
        }

        return [
            'status' => $period->status,
            'day_id' => $day?->id,
            'days' => $days->map(fn (ExamDay $d) => ['id' => $d->id, 'date' => $d->exam_date->toDateString()])->values(),
            'slots' => $slots->map(fn (ExamTimeSlot $s) => ['id' => $s->id, 'label' => $s->label()])->values(),
            'rooms' => $rooms->map(fn (ExamRoom $r) => ['id' => $r->id, 'code' => $r->code, 'building' => $r->building, 'capacity' => $r->capacity, 'is_active' => $r->is_active])->values(),
            'cells' => $cells,
            'waiting' => $this->scheduler->waitingGroups($period),
            'check' => $this->scheduler->check($period),
        ];
    }

    /**
     * Placed students as flat rows for printing and Excel.
     *
     * @param  array{day_id?: ?int, time_slot_id?: ?int, room_id?: ?int, subject_id?: ?int, lecturer_id?: ?int, batch?: ?string, candidate_id?: ?int, section_id?: ?int, search?: ?string}  $filters
     */
    public function scheduleRows(ExamPeriod $period, array $filters = []): Collection
    {
        $rows = ExamAssignment::query()
            ->where('exam_assignments.exam_period_id', $period->id)
            ->when($filters['day_id'] ?? null, fn ($q, $v) => $q->where('exam_day_id', $v))
            ->when($filters['time_slot_id'] ?? null, fn ($q, $v) => $q->where('exam_time_slot_id', $v))
            ->when($filters['room_id'] ?? null, fn ($q, $v) => $q->where('exam_room_id', $v))
            ->when($filters['section_id'] ?? null, fn ($q, $v) => $q->where('exam_section_id', $v))
            ->when($filters['candidate_id'] ?? null, fn ($q, $v) => $q->where('exam_candidate_id', $v))
            ->when($filters['subject_id'] ?? null, fn ($q, $v) => $q->whereHas('section', fn ($s) => $s->where('exam_subject_id', $v)))
            ->when($filters['lecturer_id'] ?? null, fn ($q, $v) => $q->whereHas('section', fn ($s) => $s->where('lecturer_id', $v)))
            ->when($filters['batch'] ?? null, fn ($q, $v) => $q->whereHas('candidate', fn ($c) => $c->where('batch', $v)))
            ->when($filters['search'] ?? null, fn ($q, $v) => $q->whereHas('candidate', fn ($c) => $c
                ->where('student_code', 'like', "%{$v}%")->orWhere('full_name', 'like', "%{$v}%")))
            ->with(['candidate', 'registration', 'section.subject', 'section.lecturer', 'section.room', 'section.day', 'section.timeSlot'])
            ->get();

        // Exam candidates are imported on their own; gender comes from the student record with the same ID
        // (unscoped, so campus limits never change the printed head-count).
        $genders = DB::table('students')->whereNull('deleted_at')
            ->whereIn('student_code', $rows->pluck('candidate.student_code')->unique()->all())
            ->pluck('gender', 'student_code');

        $rows = $rows
            ->map(fn (ExamAssignment $a) => [
                'assignment_id' => $a->id,
                'section_id' => $a->exam_section_id,
                'candidate_id' => $a->exam_candidate_id,
                'student_code' => $a->candidate->student_code,
                'full_name' => $a->candidate->full_name,
                'gender' => $genders[$a->candidate->student_code] ?? null,
                'phone' => $a->candidate->phone,
                'major' => $a->candidate->major,
                'batch' => $a->candidate->batch,
                'subject_id' => $a->section->exam_subject_id,
                'subject' => $a->section->subject->name_en,
                'lecturer_id' => $a->section->lecturer_id,
                'lecturer' => $a->section->lecturer?->name_en,
                'lecturer_code' => $a->section->lecturer?->code,
                'day_id' => $a->exam_day_id,
                'date' => $a->section->day->exam_date->toDateString(),
                'time' => $a->section->timeSlot->label(),
                'start_time' => substr($a->section->timeSlot->start_time, 0, 5),
                'room_id' => $a->exam_room_id,
                'room' => $a->section->room->code,
                'seat' => $a->seat_no,
                'attendance' => $a->attendance,
                // Every seat starts as Present; the mark only counts once the room's attendance was saved.
                'attendance_saved' => $a->section->attendance_saved_at !== null,
                'added_after_lock' => $a->added_after_lock,
                'paid' => $a->registration->is_paid,
                'score' => $a->score,
                'scores_saved' => $a->section->scores_saved_at !== null,
            ]);

        return $rows->sort(fn ($a, $b) => [$this->subjectLecturerKey($a['subject'], $a['lecturer']), $a['date'], $a['start_time'], $a['room'], $a['seat']]
            <=> [$this->subjectLecturerKey($b['subject'], $b['lecturer']), $b['date'], $b['start_time'], $b['room'], $b['seat']])->values();
    }

    /** Students of one room-section in seat order, for the attendance screen. */
    public function attendance(ExamSection $section): array
    {
        $section->load(['subject', 'lecturer', 'room', 'day', 'timeSlot']);
        $rows = $section->assignments()->with('candidate')->orderBy('seat_no')->get();

        return [
            'section' => $this->sectionInfo($section),
            'saved_at' => $section->attendance_saved_at?->toIso8601String(),
            'students' => $rows->map(fn (ExamAssignment $a) => [
                'assignment_id' => $a->id,
                'seat' => $a->seat_no,
                'student_code' => $a->candidate->student_code,
                'full_name' => $a->candidate->full_name,
                'batch' => $a->candidate->batch,
                'attendance' => $a->attendance,
                'added_after_lock' => $a->added_after_lock,
            ])->values(),
        ];
    }

    /**
     * Students of one room-section for score entry, in seat order. Only paid subjects are listed (a seat is
     * only ever given to a paid subject, but this keeps the rule in one visible place). A student marked
     * Reject is absent: listed so the room adds up, but can_score is false and the server refuses a score.
     */
    public function scores(ExamSection $section): array
    {
        $section->load(['subject', 'lecturer', 'room', 'day', 'timeSlot']);
        $rows = $section->assignments()->paid()->with('candidate')->orderBy('seat_no')->get();

        return [
            'section' => $this->sectionInfo($section),
            'attendance_saved_at' => $section->attendance_saved_at?->toIso8601String(),
            'saved_at' => $section->scores_saved_at?->toIso8601String(),
            'max_score' => ExamAssignment::MAX_SCORE,
            'students' => $rows->map(fn (ExamAssignment $a) => [
                'assignment_id' => $a->id,
                'seat' => $a->seat_no,
                'student_code' => $a->candidate->student_code,
                'full_name' => $a->candidate->full_name,
                'batch' => $a->candidate->batch,
                'attendance' => $a->attendance,
                'can_score' => $a->attendance !== ExamAssignment::ABSENT,
                'score' => $a->score,
            ])->values(),
        ];
    }

    /** Every section of a day (or the period), for the attendance and score pickers. */
    public function sections(ExamPeriod $period, ?int $dayId = null): Collection
    {
        return ExamSection::where('exam_period_id', $period->id)
            ->when($dayId, fn ($q) => $q->where('exam_day_id', $dayId))
            ->with(['subject', 'lecturer', 'room', 'day', 'timeSlot'])
            ->withCount([
                'assignments',
                'assignments as sheets_count' => fn ($q) => $q->whereIn('attendance', ExamAssignment::SHEET_ATTENDANCE),
                // Score entry: paid students who sat the exam, and how many of them already have a score.
                'assignments as scorable_count' => fn ($q) => $q->paid()->where('attendance', '!=', ExamAssignment::ABSENT),
                'assignments as scored_count' => fn ($q) => $q->paid()->where('attendance', '!=', ExamAssignment::ABSENT)->whereNotNull('score'),
            ])
            ->get()
            ->map(fn (ExamSection $s) => $this->sectionInfo($s) + [
                'students' => (int) $s->assignments_count,
                'sheets' => $s->attendance_saved_at ? (int) $s->sheets_count : null,
                'attendance_saved_at' => $s->attendance_saved_at?->toIso8601String(),
                'scorable' => (int) $s->scorable_count,
                'scored' => (int) $s->scored_count,
                'scores_saved_at' => $s->scores_saved_at?->toIso8601String(),
            ])
            ->sort(fn ($a, $b) => [$a['date'], $a['start_time'], $a['room'], $this->subjectLecturerKey($a['subject'], $a['lecturer'])]
                <=> [$b['date'], $b['start_time'], $b['room'], $this->subjectLecturerKey($b['subject'], $b['lecturer'])])
            ->values();
    }

    /**
     * Attendance overview for the Roster screen (on screen only, never printed): how many exams were taken,
     * missed or not recorded yet, and who was absent. Counted per exam (student x subject) of paid subjects, so a
     * student with two subjects counts twice; *_students are the distinct people. Marks only count once the
     * room's attendance is saved; until then the exam is "not recorded". Absent = Reject.
     */
    public function attendanceSummary(ExamPeriod $period, ?int $dayId = null): array
    {
        $saved = 'exam_sections.attendance_saved_at IS NOT NULL';
        $base = fn () => ExamAssignment::query()->paid()
            ->join('exam_sections', 'exam_sections.id', '=', 'exam_assignments.exam_section_id')
            ->where('exam_assignments.exam_period_id', $period->id)
            ->when($dayId, fn ($q) => $q->where('exam_assignments.exam_day_id', $dayId));

        // The same five counts for the whole scope and for each subject.
        $counts = fn ($q) => $q->selectRaw('COUNT(*) AS total')
            ->selectRaw('COUNT(DISTINCT exam_assignments.exam_candidate_id) AS total_students')
            ->selectRaw("SUM(CASE WHEN {$saved} AND exam_assignments.attendance = 'present' THEN 1 ELSE 0 END) AS present")
            ->selectRaw("SUM(CASE WHEN {$saved} AND exam_assignments.attendance = 'delay' THEN 1 ELSE 0 END) AS delay")
            ->selectRaw("SUM(CASE WHEN {$saved} AND exam_assignments.attendance = ? THEN 1 ELSE 0 END) AS absent", [ExamAssignment::ABSENT])
            ->selectRaw("SUM(CASE WHEN {$saved} THEN 0 ELSE 1 END) AS not_recorded");
        $int = fn ($row) => [
            'total' => (int) $row->total,
            'present' => (int) $row->present,
            'delay' => (int) $row->delay,
            'absent' => (int) $row->absent,
            'not_recorded' => (int) $row->not_recorded,
        ];

        $c = $counts($base())->first();
        $bySubject = $counts($base()->join('exam_subjects', 'exam_subjects.id', '=', 'exam_sections.exam_subject_id')
            ->select('exam_subjects.name_en AS subject')->groupBy('exam_subjects.id', 'exam_subjects.name_en'))
            ->get()
            ->map(fn ($row) => ['subject' => $row->subject] + $int($row))
            ->sortBy(fn ($r) => mb_strtolower($r['subject']))
            ->values();

        $absent = $base()->whereNotNull('exam_sections.attendance_saved_at')
            ->where('exam_assignments.attendance', ExamAssignment::ABSENT)
            ->select('exam_assignments.*')
            ->with(['candidate', 'section.subject', 'section.lecturer', 'section.room', 'section.day', 'section.timeSlot'])
            ->get()
            ->map(fn (ExamAssignment $a) => [
                'assignment_id' => $a->id,
                'student_code' => $a->candidate->student_code,
                'full_name' => $a->candidate->full_name,
                'phone' => $a->candidate->phone,
                'major' => $a->candidate->major,
                'batch' => $a->candidate->batch,
                'subject' => $a->section->subject->name_en,
                'lecturer' => $a->section->lecturer?->name_en,
                'date' => $a->section->day->exam_date->toDateString(),
                'time' => $a->section->timeSlot->label(),
                'start_time' => substr($a->section->timeSlot->start_time, 0, 5),
                'room' => $a->section->room->code,
                'seat' => $a->seat_no,
            ])
            ->sort(fn ($a, $b) => [$a['date'], $a['start_time'], $a['room'], $a['seat']] <=> [$b['date'], $b['start_time'], $b['room'], $b['seat']])
            ->values();

        return [
            'total' => (int) $c->total,
            'total_students' => (int) $c->total_students,
            'present' => (int) $c->present,
            'delay' => (int) $c->delay,
            'absent' => (int) $c->absent,
            'absent_students' => $absent->unique('student_code')->count(),
            'not_recorded' => (int) $c->not_recorded,
            'by_subject' => $bySubject,
            'absent_list' => $absent,
        ];
    }

    /**
     * Attendance overview as Excel, separate from the roster: sheet 1 "Summary" (the overall counts and one row
     * per subject), sheet 2 "Absent students" (who missed which exam, with phone numbers for follow-up).
     */
    public function writeAttendanceSummaryXlsx(string $path, ExamPeriod $period, array $summary, ?string $scope): void
    {
        $pct = fn (int $n, int $of) => $of > 0 ? round($n * 100 / $of, 1).'%' : '';
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $sheet = ExcelSheet::first($writer, 'Summary')
            ->title($period->title)
            ->note(trim(($period->term_title ? $period->term_title.' · ' : '').($scope ?? 'All exam days')))
            ->note('Counted per exam (a student with 2 subjects counts twice), paid subjects only. Absent = Reject, Late = Delay.')
            ->blank()
            ->section('Overall')
            ->header(['', 'Exams', '% of total'], main: false)
            ->row(['Total exams', $summary['total'], ''])
            ->row(['Present', $summary['present'], $pct($summary['present'], $summary['total'])])
            ->row(['Late (Delay)', $summary['delay'], $pct($summary['delay'], $summary['total'])])
            ->row(['Absent (Reject)', $summary['absent'], $pct($summary['absent'], $summary['total'])])
            ->row(['Attendance not saved', $summary['not_recorded'], $pct($summary['not_recorded'], $summary['total'])])
            ->blank()
            ->row(['Students', $summary['total_students'], ''])
            ->row(['Students absent from at least one exam', $summary['absent_students'], $pct($summary['absent_students'], $summary['total_students'])])
            ->blank()
            ->section('By subject')
            ->header(['Subject', 'Total', 'Present', 'Late', 'Absent', 'Not saved', 'Absent %'], main: false);
        foreach ($summary['by_subject'] as $s) {
            $sheet->row([$s['subject'], $s['total'], $s['present'], $s['delay'], $s['absent'], $s['not_recorded'], $pct($s['absent'], $s['total'])]);
        }
        $sheet->total(['All subjects', $summary['total'], $summary['present'], $summary['delay'], $summary['absent'], $summary['not_recorded'], $pct($summary['absent'], $summary['total'])]);
        $sheet->finish();

        $absent = ExcelSheet::next($writer, 'Absent students')
            ->header(['No', 'Date', 'Time', 'Room', 'Seat', 'Student ID', 'Full Name', 'Phone', 'Major', 'Batch', 'Subject', 'Lecturer']);
        foreach ($summary['absent_list'] as $i => $a) {
            $absent->row([$i + 1, $a['date'], $a['time'], $a['room'], $a['seat'], $a['student_code'], $a['full_name'], $a['phone'], $a['major'], $a['batch'], $a['subject'], $a['lecturer']]);
        }
        if ($summary['absent_list']->isEmpty()) {
            $absent->note('Nobody was marked absent'.($summary['not_recorded'] > 0 ? ' in the rooms with saved attendance.' : '.'));
        }
        $absent->finish();

        $writer->close();
    }

    /**
     * The Roster of Examination Graders: one page per exam day, one row per subject + lecturer + room + time.
     * Sheets = students marked Present or Delay; empty until the room's attendance is saved.
     */
    public function roster(ExamPeriod $period, ?int $dayId = null): array
    {
        $days = $period->days()->when($dayId, fn ($q) => $q->whereKey($dayId))->get();
        $sections = $this->sections($period, $dayId);

        return [
            'title' => $period->title,
            'term_title' => $period->term_title,
            'signers' => $this->rosterSigners($period),
            'days' => $days->map(function (ExamDay $day) use ($sections) {
                // Lecturer A-Z (by the name printed: Khmer if set, else English; no lecturer last), then subject, time, room.
                $lecturerKey = fn ($s) => ($s['lecturer_kh'] ?: $s['lecturer']) === null ? "\u{FFFF}" : mb_strtolower($s['lecturer_kh'] ?: $s['lecturer']);
                $rows = $sections->where('day_id', $day->id)
                    ->sort(fn ($a, $b) => [$lecturerKey($a), mb_strtolower($a['subject']), $a['start_time'], $a['room']]
                        <=> [$lecturerKey($b), mb_strtolower($b['subject']), $b['start_time'], $b['room']])
                    ->values();

                return [
                    'day_id' => $day->id,
                    'date' => $day->exam_date->toDateString(),
                    'lunar_text' => $day->lunar_date_text ?: $this->calendar->lunarText($day->exam_date->toImmutable()),
                    'lunar_text_calculated' => $this->calendar->lunarText($day->exam_date->toImmutable()),
                    'lunar_text_overridden' => (bool) $day->lunar_date_text,
                    'solar_text' => $this->calendar->solarText($day->exam_date->toImmutable()),
                    'rows' => $rows->map(fn ($s, $i) => [
                        'no' => $i + 1,
                        'section_id' => $s['id'],
                        'subject' => $s['subject'],
                        'lecturer' => $s['lecturer_kh'] ?: $s['lecturer'],
                        'lecturer_code' => $s['lecturer_code'],
                        'room' => $s['room'],
                        'time' => $s['time'],
                        'students' => $s['students'],
                        'sheets' => $s['sheets'],
                    ])->values(),
                ];
            })->filter(fn ($d) => $d['rows']->isNotEmpty() || $dayId)->values(),
        ];
    }

    // ---- Lecturer payment (step 08) ---------------------------------------------------------------

    /** Currency of every lecturer payment price and total (registrar's choice, 2026-12-19). */
    public const LECTURER_PAY_CURRENCY = 'USD';

    /**
     * Lecturer payment: one page per exam day, one row per subject + lecturer that day (their rooms and times
     * added together). Papers = paid students marked Present or Delay, the same papers the roster counts as
     * sheets; Reject (absent) is never paid. Total = papers x price, where the price is the subject + lecturer's
     * own price if set, else the period's price. Papers and total stay empty while a room of that row has no
     * saved attendance, so nobody is paid from a count that may still change. Rooms without a lecturer have
     * nobody to pay and are only counted (no_lecturer_rooms).
     */
    public function lecturerPay(ExamPeriod $period, ?int $dayId = null): array
    {
        $days = $period->days()->when($dayId, fn ($q) => $q->whereKey($dayId))->get();
        $sections = ExamSection::where('exam_period_id', $period->id)
            ->when($dayId, fn ($q) => $q->where('exam_day_id', $dayId))
            ->with(['subject', 'lecturer'])
            ->withCount(['assignments as papers_count' => fn ($q) => $q->paid()->whereIn('attendance', ExamAssignment::SHEET_ATTENDANCE)])
            ->get();
        $rates = ExamLecturerPayRate::where('exam_period_id', $period->id)->get()
            ->keyBy(fn (ExamLecturerPayRate $r) => $r->exam_subject_id.'|'.$r->lecturer_id);
        $defaultPrice = $period->lecturer_pay_price;

        $result = $days->map(function (ExamDay $day) use ($sections, $rates, $defaultPrice) {
            $here = $sections->where('exam_day_id', $day->id);
            $rows = $here->whereNotNull('lecturer_id')
                ->groupBy(fn (ExamSection $s) => $s->exam_subject_id.'|'.$s->lecturer_id)
                ->map(function (Collection $group, string $key) use ($rates, $defaultPrice) {
                    $first = $group->first();
                    $rate = $rates->get($key);
                    $pending = $group->whereNull('attendance_saved_at')->count();
                    $papers = $pending ? null : (int) $group->sum('papers_count');
                    $price = $rate?->price ?? $defaultPrice;

                    return [
                        'subject_id' => $first->exam_subject_id,
                        'subject' => $first->subject->name_en,
                        'lecturer_id' => $first->lecturer_id,
                        'lecturer' => $first->lecturer->name_kh ?: $first->lecturer->name_en,
                        'lecturer_code' => $first->lecturer->code,
                        'rooms' => $group->count(),
                        'pending_rooms' => $pending,
                        'papers' => $papers,
                        'price' => $price,
                        'custom_price' => $rate?->price,
                        'note' => $rate?->note,
                        // Rounded to cents: the printed total must equal papers x price exactly.
                        'total' => $papers !== null && $price !== null ? round($papers * $price, 2) : null,
                    ];
                })
                // Lecturer A-Z by the printed name, then subject, like the roster.
                ->sortBy(fn ($r) => [mb_strtolower($r['lecturer']), mb_strtolower($r['subject'])])
                ->values()
                ->map(fn ($r, $i) => ['no' => $i + 1] + $r);

            return [
                'day_id' => $day->id,
                'date' => $day->exam_date->toDateString(),
                'lunar_text' => $day->lunar_date_text ?: $this->calendar->lunarText($day->exam_date->toImmutable()),
                'solar_text' => $this->calendar->solarText($day->exam_date->toImmutable()),
                'rows' => $rows,
                'papers' => (int) $rows->sum('papers'),
                'amount' => round($rows->sum('total'), 2),
                // Rows not yet in the total: attendance not saved, or no price set.
                'incomplete_rows' => $rows->whereNull('total')->count(),
                'no_lecturer_rooms' => $here->whereNull('lecturer_id')->count(),
            ];
        })->filter(fn ($d) => $d['rows']->isNotEmpty() || $d['no_lecturer_rooms'] > 0 || $dayId)->values();

        return [
            'title' => $period->title,
            'term_title' => $period->term_title,
            'currency' => self::LECTURER_PAY_CURRENCY,
            'default_price' => $defaultPrice,
            'signers' => $this->lecturerPaySigners($period),
            'days' => $result,
            'papers' => (int) $result->sum('papers'),
            'amount' => round($result->sum('amount'), 2),
        ];
    }

    /** The four signature blocks under the lecturer payment list; the right one (the preparer) carries the day's dates. */
    public const DEFAULT_LECTURER_PAY_SIGNERS = [
        ['heading' => 'បានឃើញ និង ឯកភាព', 'position' => 'ការិយាល័យសិក្សា', 'name' => ''],
        ['heading' => 'ពិនិត្យដោយ', 'position' => 'ការិយាល័យហិរញ្ញវត្ថុ', 'name' => ''],
        ['heading' => '', 'position' => '', 'name' => ''],
        ['heading' => 'រៀបចំដោយ', 'position' => 'កិច្ចការប្រឡង', 'name' => ''],
    ];

    /** This period's lecturer payment signers; a period that has none yet reuses the most recently saved ones, then the defaults. */
    public function lecturerPaySigners(ExamPeriod $period): array
    {
        $saved = $period->lecturer_pay_signers
            ?? ExamPeriod::query()->whereNotNull('lecturer_pay_signers')->latest('updated_at')->value('lecturer_pay_signers');
        $saved = is_string($saved) ? json_decode($saved, true) : $saved;

        return array_map(
            fn (array $default, int $i) => array_map(fn ($key) => (string) ($saved[$i][$key] ?? $default[$key]), ['heading' => 'heading', 'position' => 'position', 'name' => 'name']),
            self::DEFAULT_LECTURER_PAY_SIGNERS, array_keys(self::DEFAULT_LECTURER_PAY_SIGNERS),
        );
    }

    /**
     * The four signature blocks under the roster, left to right. The last one (the preparer) also carries the
     * day's lunar and solar date; the others get a blank "ថ្ងៃ ទី ខែ ឆ្នាំ" line to fill in by hand.
     * A block left completely blank is not printed (see visibleRosterSigners), so the third one is optional.
     */
    public const DEFAULT_ROSTER_SIGNERS = [
        ['heading' => 'បានឃើញ និង ឯកភាព', 'position' => 'ការិយាល័យសិក្សា', 'name' => 'លោក. ឈឹម គឹមលី'],
        ['heading' => 'ទទួលវិញ្ញាសាដោយ', 'position' => 'អនុប្រធាន ការិយាល័យកម្មវិធីសិក្សា និងអភិវឌ្ឍន៍', 'name' => 'កញ្ញា. គីណា ម៉ាថាវី'],
        ['heading' => '', 'position' => '', 'name' => ''],
        ['heading' => 'រៀបចំដោយ', 'position' => 'កិច្ចការប្រឡង', 'name' => 'ថៃ ងួនឡេង'],
    ];

    /** Index of the preparer's block: the one that carries the day's dates instead of a blank date line. */
    public const PREPARER_SIGNER = 3;

    /** This period's signers; a period that has none yet reuses the most recently saved ones, then the defaults. */
    public function rosterSigners(ExamPeriod $period): array
    {
        $saved = $period->roster_signers
            ?? ExamPeriod::query()->whereNotNull('roster_signers')->latest('updated_at')->value('roster_signers');
        $saved = is_string($saved) ? json_decode($saved, true) : $saved;
        // Saved before there were four blocks: [left, middle, preparer]. Slot the new empty block in before the
        // preparer so each saved block keeps its place.
        if (is_array($saved) && count($saved) === 3) {
            array_splice($saved, 2, 0, [['heading' => '', 'position' => '', 'name' => '']]);
        }

        return array_map(
            fn (array $default, int $i) => array_map(fn ($key) => (string) ($saved[$i][$key] ?? $default[$key]), ['heading' => 'heading', 'position' => 'position', 'name' => 'name']),
            self::DEFAULT_ROSTER_SIGNERS, array_keys(self::DEFAULT_ROSTER_SIGNERS),
        );
    }

    /**
     * The four signature blocks under the score list, left to right; the right one gets the exam stamp.
     * Separate from the roster's blocks because different people sign. A block left blank is not printed.
     */
    public const DEFAULT_SCORE_SIGNERS = [
        ['heading' => 'ហត្ថលេខាសាស្ត្រាចារ្យ', 'position' => '', 'name' => ''],
        ['heading' => 'បានឃើញ និងឯកភាព', 'position' => 'ដោយព្រឹទ្ធបុរស-រង', 'name' => ''],
        ['heading' => '', 'position' => '', 'name' => ''],
        ['heading' => 'ការិយាល័យសិក្សា', 'position' => '', 'name' => ''],
    ];

    /** Index of the score list block the exam stamp goes under. */
    public const SCORE_STAMP_SIGNER = 3;

    /** This period's score list signers; a period that has none yet reuses the most recently saved ones, then the defaults. */
    public function scoreSigners(ExamPeriod $period): array
    {
        $saved = $period->score_signers
            ?? ExamPeriod::query()->whereNotNull('score_signers')->latest('updated_at')->value('score_signers');
        $saved = is_string($saved) ? json_decode($saved, true) : $saved;

        return array_map(
            fn (array $default, int $i) => array_map(fn ($key) => (string) ($saved[$i][$key] ?? $default[$key]), ['heading' => 'heading', 'position' => 'position', 'name' => 'name']),
            self::DEFAULT_SCORE_SIGNERS, array_keys(self::DEFAULT_SCORE_SIGNERS),
        );
    }

    /**
     * The four signature blocks under the payment list Excel, left to right. Like the roster, the right block
     * (the preparer) sits under the export date; the others get a blank date line. A blank block is not printed.
     */
    public const DEFAULT_PAYMENT_SIGNERS = [
        ['heading' => 'បានឃើញ និង ឯកភាព', 'position' => 'ការិយាល័យសិក្សា', 'name' => ''],
        ['heading' => 'ពិនិត្យដោយ', 'position' => 'ការិយាល័យហិរញ្ញវត្ថុ', 'name' => ''],
        ['heading' => '', 'position' => '', 'name' => ''],
        ['heading' => 'រៀបចំដោយ', 'position' => 'កិច្ចការប្រឡង', 'name' => ''],
    ];

    /** This period's payment list signers; a period that has none yet reuses the most recently saved ones, then the defaults. */
    public function paymentSigners(ExamPeriod $period): array
    {
        $saved = $period->payment_signers
            ?? ExamPeriod::query()->whereNotNull('payment_signers')->latest('updated_at')->value('payment_signers');
        $saved = is_string($saved) ? json_decode($saved, true) : $saved;

        return array_map(
            fn (array $default, int $i) => array_map(fn ($key) => (string) ($saved[$i][$key] ?? $default[$key]), ['heading' => 'heading', 'position' => 'position', 'name' => 'name']),
            self::DEFAULT_PAYMENT_SIGNERS, array_keys(self::DEFAULT_PAYMENT_SIGNERS),
        );
    }

    /** Score list footer column spans [first, last] (0-based, columns A..G) for 1 to 4 signature blocks. */
    private const SCORE_SIGN_BLOCKS = [
        1 => [[4, 6]],
        2 => [[0, 3], [4, 6]],
        3 => [[0, 1], [2, 3], [4, 6]],
        4 => [[0, 1], [2, 3], [4, 4], [5, 6]],
    ];

    /**
     * The score list blocks to print with their column spans: [['signer' => ..., 'cols' => [first, last], 'stamp' => bool]].
     * Blank blocks are left out, so the rest spread across the page.
     */
    private function scoreSignBlocks(ExamPeriod $period): array
    {
        $visible = array_filter($this->scoreSigners($period), fn ($s) => trim($s['heading'].$s['position'].$s['name']) !== '');
        $spans = self::SCORE_SIGN_BLOCKS[count($visible)] ?? [];
        $blocks = [];
        foreach (array_keys($visible) as $k => $i) {
            $blocks[] = ['signer' => $visible[$i], 'cols' => $spans[$k], 'stamp' => $i === self::SCORE_STAMP_SIGNER];
        }

        return $blocks;
    }

    /**
     * The blocks to print, left to right, each with 'date_line' (true = blank hand-written date line; false for
     * the preparer, whose dates are printed above). A block with no heading, position or name is left out.
     */
    private function visibleRosterSigners(array $signers): array
    {
        $visible = [];
        foreach (array_values($signers) as $i => $s) {
            if (trim(($s['heading'] ?? '').($s['position'] ?? '').($s['name'] ?? '')) !== '') {
                $visible[] = $s + ['date_line' => $i !== self::PREPARER_SIGNER];
            }
        }

        return $visible;
    }

    /** Footer column spans [first, last] (0-based, columns A..M) for 1 to 4 signature blocks. */
    private const ROSTER_SIGN_BLOCKS = [
        1 => [[0, 12]],
        2 => [[0, 5], [6, 12]],
        3 => [[0, 3], [4, 8], [9, 12]],
        4 => [[0, 2], [3, 6], [7, 9], [10, 12]],
    ];

    // ---- Excel ------------------------------------------------------------------------------------

    public function writeScheduleXlsx(string $path, Collection $rows): void
    {
        $this->writeXlsx($path, 'Schedule',
            ['No', 'Student ID', 'Full Name', 'Phone', 'Major', 'Batch', 'Subject', 'Lecturer', 'Date', 'Time', 'Room', 'Seat', 'Note'],
            $rows->values()->map(fn ($r, $i) => [
                $i + 1, $r['student_code'], $r['full_name'], $r['phone'], $r['major'], $r['batch'], $r['subject'], $r['lecturer'],
                $r['date'], $r['time'], $r['room'], $r['seat'], $r['added_after_lock'] ? 'Added after lock' : null,
            ]));
    }

    /** Column widths (characters) of the payment list, A..M: 13 columns, so the roster's signature spans fit. */
    private const PAYMENT_WIDTHS = [5, 12, 24, 12, 16, 7, 9, 9, 28, 20, 10, 12, 10];

    /**
     * Payment list: one row per student x subject (registrations must be loaded with subject, lecturer, assignment),
     * laid out like the roster: logo, country heading, student-list title, term, the export day's lunar and solar
     * date, the table, then the period's payment signature blocks. A4 landscape, fitted to one page wide.
     *
     * @param  Collection<int, ExamCandidate>  $candidates
     */
    public function writeCandidatesXlsx(string $path, ExamPeriod $period, Collection $candidates): void
    {
        // The export day in Cambodia: the app clock is UTC, so an export before 7am would otherwise show yesterday.
        $today = now('Asia/Phnom_Penh')->toDateString();
        $lunarText = $this->calendar->lunarText($today);
        $solarText = $this->calendar->solarText($today);
        $signers = $this->visibleRosterSigners($this->paymentSigners($period));
        $blocks = self::ROSTER_SIGN_BLOCKS[count($signers)] ?? [];

        // The student's own count (paid of total) is repeated on each of their rows, as plain numbers so Excel can filter and sum.
        $rows = $candidates->flatMap(fn (ExamCandidate $c) => $c->registrations
            ->sortBy(fn ($r) => mb_strtolower($r->subject->name_en))
            ->map(fn ($r) => [
                $c->student_code, $c->full_name, $c->phone, $c->major, $c->batch,
                $c->registrations->where('is_paid', true)->count(), $c->registrations->count(),
                $r->subject->name_en, $r->lecturer?->name_en,
                $r->is_paid ? 'Paid' : 'Not paid',
                $r->is_paid ? $r->paid_marked_at?->toDateString() : null,
                $r->assignment ? 'Yes' : 'No',
            ]));

        $rows = $rows->values();

        // Rows (1-based): 1-2 country heading, 3 blank, 4 room for the logo, 5-8 titles, 9 table header, then the
        // subject rows, a blank row and the footer (2 date lines, heading, position, blank date line, 3 signing rows, name).
        $lastCol = count(self::PAYMENT_WIDTHS) - 1;
        $footer = 9 + max(1, $rows->count()) + 2;
        $options = ExcelFormat::options();
        $options->setPageSetup(new PageSetup(PageOrientation::LANDSCAPE, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.25, 0.25, 0.25, 0.25, 0, 0));
        foreach ([1, 2] as $r) {
            $options->mergeCells(9, $r, $lastCol, $r);
        }
        foreach ([5, 6, 7, 8] as $r) {
            $options->mergeCells(0, $r, $lastCol, $r);
        }
        if ($rows->isEmpty()) {
            $options->mergeCells(0, 10, $lastCol, 10);
        }
        $options->mergeCells(6, $footer, $lastCol, $footer);
        $options->mergeCells(6, $footer + 1, $lastCol, $footer + 1);
        foreach ([2, 3, 4, 8] as $offset) {
            foreach ($blocks as [$from, $to]) {
                $options->mergeCells($from, $footer + $offset, $to, $footer + $offset);
            }
        }

        $thin = fn (string $side) => new BorderPart($side, Color::BLACK, Border::WIDTH_THIN, Border::STYLE_SOLID);
        $box = new Border($thin(Border::TOP), $thin(Border::RIGHT), $thin(Border::BOTTOM), $thin(Border::LEFT));
        $base = fn () => (new Style)->setFontName(ExcelFormat::FONT)->setFontSize(10)->setShouldWrapText(false)
            ->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn (int $size) => $base()->setFontBold()->setFontSize($size)->setCellAlignment(CellAlignment::CENTER);
        $header = $base()->setFontBold()->setFontSize(9)->setBackgroundColor('8FD0EE')->setBorder($box)
            ->setCellAlignment(CellAlignment::CENTER)->setShouldWrapText(true);
        $cell = $base()->setBorder($box)->setShouldShrinkToFit(true);
        $center = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER);
        // Paid green, Not paid light red, so unpaid subjects stand out on the printed page.
        $paid = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER)->setBackgroundColor('C6EFCE');
        $unpaid = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER)->setBackgroundColor('FFC7CE');
        $dateRight = $base()->setCellAlignment(CellAlignment::RIGHT);
        $blankDate = $base()->setFontBold()->setCellAlignment(CellAlignment::CENTER);
        $at = fn (int $col, ?string $text) => array_fill(0, $col, null) + [$col => $text];
        $footerRow = function (array $texts) use ($blocks) {
            $cells = array_fill(0, count(self::PAYMENT_WIDTHS), null);
            foreach ($blocks as $b => [$from]) {
                $cells[$from] = $texts[$b] ?? null;
            }

            return $cells;
        };

        $writer = new XlsxWriter($options);
        $writer->openToFile($path);
        $sheet = $writer->getCurrentSheet();
        $sheet->setName('Students');
        foreach (self::PAYMENT_WIDTHS as $col => $w) {
            $sheet->setColumnWidth($w, $col + 1);
        }

        $writer->addRow(ExcelFormat::valueRow($at(9, 'ព្រះរាជាណាចក្រកម្ពុជា'), $muol(12))->setHeight(26));
        $writer->addRow(ExcelFormat::valueRow($at(9, 'ជាតិ សាសនា ព្រះមហាក្សត្រ'), $muol(11))->setHeight(26));
        $writer->addRow(ExcelFormat::valueRow([])->setHeight(16));
        $writer->addRow(ExcelFormat::valueRow([])->setHeight(40)); // room for the logo (rows 1-4)
        $writer->addRow(ExcelFormat::valueRow([$this->studentListTitle($period)], $muol(13))->setHeight(28));
        $writer->addRow(ExcelFormat::valueRow([$period->term_title], $muol(12))->setHeight(28));
        $writer->addRow(ExcelFormat::valueRow([$lunarText], $muol(11))->setHeight(26));
        $writer->addRow(ExcelFormat::valueRow([$solarText], $muol(11))->setHeight(26));
        $writer->addRow(ExcelFormat::valueRow(
            ['No', 'Student ID', 'Full Name', 'Phone', 'Major', 'Batch', 'Subjects paid', 'Total subjects', 'Subject', 'Lecturer', 'Payment', 'Marked paid on', 'In schedule'],
            $header,
        )->setHeight(34));

        foreach ($rows as $i => $r) {
            $writer->addRow((new Row([
                ExcelFormat::valueCell($i + 1, $center),
                ExcelFormat::valueCell($r[0], $center),
                ExcelFormat::valueCell($r[1], $cell),
                ExcelFormat::valueCell($r[2] ?? '', $center),
                ExcelFormat::valueCell($r[3] ?? '', $cell),
                ExcelFormat::valueCell($r[4] ?? '', $center),
                ExcelFormat::valueCell($r[5], $center),
                ExcelFormat::valueCell($r[6], $center),
                ExcelFormat::valueCell($r[7], $cell),
                ExcelFormat::valueCell($r[8] ?? '', $cell),
                ExcelFormat::valueCell($r[9], $r[9] === 'Paid' ? $paid : $unpaid),
                ExcelFormat::valueCell($r[10] ?? '', $center),
                ExcelFormat::valueCell($r[11], $center),
            ]))->setHeight(22));
        }
        if ($rows->isEmpty()) {
            $writer->addRow(ExcelFormat::valueRow(['No students match these filters.'], $center)->setHeight(22));
        }

        // Footer: the filled signature blocks; the date lines on the right belong to the preparer (right block).
        $blank = 'ថ្ងៃ          ទី          ខែ          ឆ្នាំ២០';
        $writer->addRow(ExcelFormat::valueRow([])->setHeight(12));
        $writer->addRow(ExcelFormat::valueRow($at(6, $lunarText), $dateRight)->setHeight(20));
        $writer->addRow(ExcelFormat::valueRow($at(6, $solarText), $dateRight)->setHeight(20));
        $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'heading')), $muol(10))->setHeight(24));
        $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'position')), $muol(10))->setHeight(24));
        $writer->addRow(ExcelFormat::valueRow($footerRow(array_map(fn ($s) => $s['date_line'] ? $blank : null, $signers)), $blankDate)->setHeight(22));
        foreach ([1, 2, 3] as $_) {
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(20));
        }
        $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'name')), $muol(10))->setHeight(26));
        $writer->close();
        $this->addLogo($path, 1);
    }

    /**
     * "បញ្ជីរាយនាមនិស្សិតប្រឡងសងលើកទី១": the student list title, with the retake round (លើកទី…) taken from the
     * period title, which names the graders' roster. Falls back to the title without a round number.
     */
    private function studentListTitle(ExamPeriod $period): string
    {
        $title = 'បញ្ជីរាយនាមនិស្សិតប្រឡងសង';
        if (preg_match('/លើកទី\s*([0-9០-៩]+)/u', (string) $period->title, $m)) {
            $title .= 'លើកទី'.KhmerCalendar::digits($m[1]);
        }

        return $title;
    }

    /** Attendance results (Present / Delay / Reject) per student, in exam order: date, time, room, seat. */
    public function writeAttendanceResultsXlsx(string $path, Collection $rows): void
    {
        $labels = ['present' => 'Present', 'delay' => 'Delay', 'reject' => 'Reject'];
        $rows = $rows->sort(fn ($a, $b) => [$a['date'], $a['start_time'], $a['room'], $a['seat']] <=> [$b['date'], $b['start_time'], $b['room'], $b['seat']]);

        $this->writeXlsx($path, 'Attendance',
            ['No', 'Date', 'Time', 'Room', 'Subject', 'Lecturer', 'Seat', 'Student ID', 'Full Name', 'Batch', 'Attendance', 'Note'],
            $rows->values()->map(fn ($r, $i) => [
                $i + 1, $r['date'], $r['time'], $r['room'], $r['subject'], $r['lecturer'], $r['seat'],
                $r['student_code'], $r['full_name'], $r['batch'],
                $r['attendance_saved'] ? ($labels[$r['attendance']] ?? $r['attendance']) : 'Not recorded',
                $r['added_after_lock'] ? 'Added after lock' : null,
            ]));
    }

    /**
     * Score results (step 07): one row per paid student per subject, in the schedule order (subject, lecturer,
     * day, time, room, seat). Result: the score; "Absent" for Reject (no paper, never a score); "Attendance
     * not saved" while absence is not known; blank when the student sat the exam but has no score yet.
     */
    public function writeScoreResultsXlsx(string $path, Collection $rows): void
    {
        $rows = $rows->where('paid', true)->values();

        $this->writeXlsx($path, 'Scores',
            ['No', 'Subject', 'Lecturer', 'Date', 'Time', 'Room', 'Seat', 'Student ID', 'Full Name', 'Major', 'Batch', 'Score / '.ExamAssignment::MAX_SCORE, 'Note'],
            $rows->map(fn ($r, $i) => [
                $i + 1, $r['subject'], $r['lecturer'], $r['date'], $r['time'], $r['room'], $r['seat'],
                $r['student_code'], $r['full_name'], $r['major'], $r['batch'],
                // A number stays a number so the registrar can sum and average it in Excel.
                $r['score'],
                match (true) {
                    ! $r['attendance_saved'] => 'Attendance not saved',
                    $r['attendance'] === ExamAssignment::ABSENT => 'Absent',
                    $r['attendance'] === 'delay' => 'Came late',
                    default => null,
                },
            ]));
    }

    /** Column widths (characters) of the roster, A..M, in the printed page's proportions. */
    private const ROSTER_WIDTHS = [5, 22, 17, 8, 13, 10, 11, 11, 11, 11, 11, 13, 10];

    /**
     * Roster of Examination Graders: one sheet per exam day, laid out like the printed page (logo, country
     * heading, title lines, blue header row, Khmer row numbers, handwriting columns left blank).
     * A4 landscape, 0.25 in margins, fitted to one page wide.
     */
    public function writeRosterXlsx(string $path, array $roster): void
    {
        $days = collect($roster['days'])->values();
        $count = max(1, $days->count());
        $lastCol = count(self::ROSTER_WIDTHS) - 1;
        $signers = $this->visibleRosterSigners($roster['signers'] ?? self::DEFAULT_ROSTER_SIGNERS);
        $blocks = self::ROSTER_SIGN_BLOCKS[count($signers)] ?? [];
        // Rows (1-based): 1-3 country heading, 4 blank, 5-8 titles, 9 table header, then one row per exam,
        // a blank row and the footer (2 date lines, heading, position, blank date line, 3 signing rows, name).
        $bodyRows = fn ($day) => $day ? max(1, count($day['rows'])) : 0;
        $footerStart = fn ($day) => 9 + $bodyRows($day) + 2;

        $options = ExcelFormat::options();
        $options->setPageSetup(new PageSetup(PageOrientation::LANDSCAPE, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.25, 0.25, 0.25, 0.25, 0, 0));
        for ($i = 0; $i < $count; $i++) {
            $day = $days[$i] ?? null;
            foreach ([1, 2, 3] as $r) {
                $options->mergeCells(9, $r, $lastCol, $r, $i);
            }
            foreach ([5, 6, 7, 8] as $r) {
                $options->mergeCells(0, $r, $lastCol, $r, $i);
            }
            if ($day && count($day['rows']) === 0) {
                $options->mergeCells(0, 10, $lastCol, 10, $i);
            }
            $f = $footerStart($day);
            $options->mergeCells(6, $f, $lastCol, $f, $i);
            $options->mergeCells(6, $f + 1, $lastCol, $f + 1, $i);
            foreach ([2, 3, 4, 8] as $offset) {
                foreach ($blocks as [$from, $to]) {
                    $options->mergeCells($from, $f + $offset, $to, $f + $offset, $i);
                }
            }
        }

        $thin = fn (string $side) => new BorderPart($side, Color::BLACK, Border::WIDTH_THIN, Border::STYLE_SOLID);
        $box = new Border($thin(Border::TOP), $thin(Border::RIGHT), $thin(Border::BOTTOM), $thin(Border::LEFT));
        $base = fn () => (new Style)->setFontName(ExcelFormat::FONT)->setFontSize(10)->setShouldWrapText(false)
            ->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn (int $size) => $base()->setFontBold()->setFontSize($size)->setCellAlignment(CellAlignment::CENTER);
        $heading = fn (int $size) => $base()->setFontBold()->setFontSize($size)->setCellAlignment(CellAlignment::CENTER);
        $header = $base()->setFontBold()->setFontSize(9)->setBackgroundColor('8FD0EE')->setBorder($box)
            ->setCellAlignment(CellAlignment::CENTER)->setShouldWrapText(true);
        // Body styles; a room where every student was absent (sheets = 0) is filled light red.
        $body = function (bool $red) use ($base, $box) {
            $fill = fn (Style $s) => $red ? $s->setBackgroundColor('FFC7CE') : $s;

            return [
                'cell' => $fill($base()->setBorder($box)->setShouldShrinkToFit(true)),
                'center' => $fill($base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER)->setShouldShrinkToFit(true)),
                'bold' => $fill($base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER)->setFontBold()),
            ];
        };
        $plain = $body(false);
        $red = $body(true);
        $dateRight = $base()->setCellAlignment(CellAlignment::RIGHT);
        $blankDate = $base()->setFontBold()->setCellAlignment(CellAlignment::CENTER);
        $width = count(self::ROSTER_WIDTHS);
        $footerRow = function (array $texts) use ($blocks, $width) {
            $cells = array_fill(0, $width, null);
            foreach ($blocks as $b => [$from]) {
                $cells[$from] = $texts[$b] ?? null;
            }

            return $cells;
        };
        $at = fn (int $col, ?string $text) => array_fill(0, $col, null) + [$col => $text];

        $writer = new XlsxWriter($options);
        $writer->openToFile($path);
        foreach ($days->isEmpty() ? [null] : $days as $i => $day) {
            if ($i > 0) {
                $writer->addNewSheetAndMakeItCurrent();
            }
            $sheet = $writer->getCurrentSheet();
            foreach (self::ROSTER_WIDTHS as $col => $w) {
                $sheet->setColumnWidth($w, $col + 1);
            }
            if ($day) {
                $sheet->setName($day['date']);
            }

            $writer->addRow(ExcelFormat::valueRow($at(9, 'ព្រះរាជាណាចក្រកម្ពុជា'), $muol(12))->setHeight(26));
            $writer->addRow(ExcelFormat::valueRow($at(9, 'ជាតិ សាសនា ព្រះមហាក្សត្រ'), $muol(11))->setHeight(26));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(16));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(40)); // room for the logo (rows 1-4)
            $writer->addRow(ExcelFormat::valueRow([$roster['title']], $muol(13))->setHeight(28));
            $writer->addRow(ExcelFormat::valueRow([$roster['term_title']], $muol(12))->setHeight(28));
            $writer->addRow(ExcelFormat::valueRow([$day['lunar_text'] ?? null], $heading(11))->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow([$day['solar_text'] ?? null], $heading(11))->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow(self::ROSTER_HEADERS, $header)->setHeight(42));

            foreach ($day['rows'] ?? [] as $r) {
                $s = $r['sheets'] === 0 ? $red : $plain;
                $writer->addRow((new Row([
                    ExcelFormat::valueCell(KhmerCalendar::digits($r['no']), $s['center']),
                    ExcelFormat::valueCell($r['subject'], $s['cell']),
                    ExcelFormat::valueCell($r['lecturer'] ?? '', $s['cell']),
                    ExcelFormat::valueCell($r['room'], $s['center']),
                    ExcelFormat::valueCell($r['time'], $s['center']),
                    ExcelFormat::valueCell($r['sheets'] ?? '', $s['bold']),
                    ExcelFormat::valueCell($r['lecturer_code'] ?? '', $s['center']),
                    ...array_map(fn () => ExcelFormat::valueCell('', $s['cell']), range(1, 6)),
                ]))->setHeight(24));
            }
            if ($day && count($day['rows']) === 0) {
                $writer->addRow(ExcelFormat::valueRow(['No exams scheduled on this day.'], $plain['center'])->setHeight(24));
            }

            // Footer: the signature blocks that are filled in; the date lines on the right belong to the preparer.
            $blank = 'ថ្ងៃ          ទី          ខែ          ឆ្នាំ២០';
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(12));
            $writer->addRow(ExcelFormat::valueRow($at(6, $day['lunar_text'] ?? null), $dateRight)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($at(6, $day['solar_text'] ?? null), $dateRight)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'heading')), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'position')), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_map(fn ($s) => $s['date_line'] ? $blank : null, $signers)), $blankDate)->setHeight(22));
            foreach ([1, 2, 3] as $_) {
                $writer->addRow(ExcelFormat::valueRow([])->setHeight(20));
            }
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'name')), $muol(10))->setHeight(26));
        }
        $writer->close();
        $this->addLogo($path, $count);
    }

    /** Column widths (characters) of the lecturer payment list, A..H. */
    private const LECTURER_PAY_WIDTHS = [6, 30, 26, 12, 14, 16, 16, 16];

    public const LECTURER_PAY_HEADERS = ['ល.រ', 'ឈ្មោះវិញ្ញាសា', 'ឈ្មោះសាស្ត្រាចារ្យ', 'អត្តលេខ', 'ចំនួនច្បាប់វិញ្ញាសា', 'តម្លៃ (១ច្បាប់វិញ្ញាសា)', 'តម្លៃសរុប', 'ផ្សេងៗ'];

    /** Footer column spans [first, last] (0-based, columns A..H) for 1 to 4 signature blocks. */
    private const LECTURER_PAY_SIGN_BLOCKS = [
        1 => [[0, 7]],
        2 => [[0, 3], [4, 7]],
        3 => [[0, 2], [3, 4], [5, 7]],
        4 => [[0, 1], [2, 3], [4, 5], [6, 7]],
    ];

    /**
     * Lecturer payment list: one sheet per exam day, laid out like the roster (logo, country heading, title
     * lines, the day's lunar and solar date, blue header row) with a total row and the signature blocks.
     * Prices and totals are real numbers in a dollar format, so the finance office can add them up.
     * A row whose papers or price are not known yet is filled light red and left out of the total.
     */
    public function writeLecturerPayXlsx(string $path, array $pay): void
    {
        $days = collect($pay['days'])->values();
        $count = max(1, $days->count());
        $lastCol = count(self::LECTURER_PAY_WIDTHS) - 1;
        $signers = $this->visibleRosterSigners($pay['signers'] ?? self::DEFAULT_LECTURER_PAY_SIGNERS);
        $blocks = self::LECTURER_PAY_SIGN_BLOCKS[count($signers)] ?? [];
        // Rows (1-based): 1-3 country heading, 4 logo room, 5-8 titles, 9 header, 10.. one row per subject +
        // lecturer (or a "no exams" row), the total row, a blank row, then the footer.
        $bodyRows = fn ($day) => $day ? max(1, count($day['rows'])) : 0;
        $totalRow = fn ($day) => 10 + $bodyRows($day);
        $footerStart = fn ($day) => $totalRow($day) + 2;

        $options = ExcelFormat::options();
        $options->setPageSetup(new PageSetup(PageOrientation::LANDSCAPE, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.25, 0.25, 0.25, 0.25, 0, 0));
        for ($i = 0; $i < $count; $i++) {
            $day = $days[$i] ?? null;
            foreach ([1, 2, 3] as $r) {
                $options->mergeCells(5, $r, $lastCol, $r, $i);
            }
            foreach ([5, 6, 7, 8] as $r) {
                $options->mergeCells(0, $r, $lastCol, $r, $i);
            }
            if ($day && count($day['rows']) === 0) {
                $options->mergeCells(0, 10, $lastCol, 10, $i);
            }
            if ($day) {
                $options->mergeCells(0, $totalRow($day), 3, $totalRow($day), $i);
            }
            $f = $footerStart($day);
            $options->mergeCells(4, $f, $lastCol, $f, $i);
            $options->mergeCells(4, $f + 1, $lastCol, $f + 1, $i);
            foreach ([2, 3, 4, 8] as $offset) {
                foreach ($blocks as [$from, $to]) {
                    $options->mergeCells($from, $f + $offset, $to, $f + $offset, $i);
                }
            }
        }

        $thin = fn (string $side) => new BorderPart($side, Color::BLACK, Border::WIDTH_THIN, Border::STYLE_SOLID);
        $box = new Border($thin(Border::TOP), $thin(Border::RIGHT), $thin(Border::BOTTOM), $thin(Border::LEFT));
        $base = fn () => (new Style)->setFontName(ExcelFormat::FONT)->setFontSize(10)->setShouldWrapText(false)
            ->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn (int $size) => $base()->setFontBold()->setFontSize($size)->setCellAlignment(CellAlignment::CENTER);
        $header = $base()->setFontBold()->setFontSize(9)->setBackgroundColor('8FD0EE')->setBorder($box)
            ->setCellAlignment(CellAlignment::CENTER)->setShouldWrapText(true);
        $money = '"$"#,##0.00';
        $body = function (bool $red) use ($base, $box, $money) {
            $fill = fn (Style $s) => $red ? $s->setBackgroundColor('FFC7CE') : $s;

            return [
                'cell' => $fill($base()->setBorder($box)->setShouldShrinkToFit(true)),
                'center' => $fill($base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER)->setShouldShrinkToFit(true)),
                'money' => $fill($base()->setBorder($box)->setCellAlignment(CellAlignment::RIGHT)->setFormat($money)),
                'bold_money' => $fill($base()->setBorder($box)->setCellAlignment(CellAlignment::RIGHT)->setFontBold()->setFormat($money)),
            ];
        };
        $plain = $body(false);
        $red = $body(true);
        $totalLabel = $base()->setBorder($box)->setFontBold()->setCellAlignment(CellAlignment::CENTER)->setBackgroundColor('F2F2F2');
        $totalNumber = $base()->setBorder($box)->setFontBold()->setCellAlignment(CellAlignment::CENTER)->setBackgroundColor('F2F2F2');
        $totalMoney = $base()->setBorder($box)->setFontBold()->setCellAlignment(CellAlignment::RIGHT)->setBackgroundColor('F2F2F2')->setFormat($money);
        $dateRight = $base()->setCellAlignment(CellAlignment::RIGHT);
        $blankDate = $base()->setFontBold()->setCellAlignment(CellAlignment::CENTER);
        $width = count(self::LECTURER_PAY_WIDTHS);
        $footerRow = function (array $texts) use ($blocks, $width) {
            $cells = array_fill(0, $width, null);
            foreach ($blocks as $b => [$from]) {
                $cells[$from] = $texts[$b] ?? null;
            }

            return $cells;
        };
        $at = fn (int $col, ?string $text) => array_fill(0, $col, null) + [$col => $text];

        $writer = new XlsxWriter($options);
        $writer->openToFile($path);
        foreach ($days->isEmpty() ? [null] : $days as $i => $day) {
            if ($i > 0) {
                $writer->addNewSheetAndMakeItCurrent();
            }
            $sheet = $writer->getCurrentSheet();
            foreach (self::LECTURER_PAY_WIDTHS as $col => $w) {
                $sheet->setColumnWidth($w, $col + 1);
            }
            if ($day) {
                $sheet->setName($day['date']);
            }

            $writer->addRow(ExcelFormat::valueRow($at(5, 'ព្រះរាជាណាចក្រកម្ពុជា'), $muol(12))->setHeight(26));
            $writer->addRow(ExcelFormat::valueRow($at(5, 'ជាតិ សាសនា ព្រះមហាក្សត្រ'), $muol(11))->setHeight(26));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(16));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(40)); // room for the logo (rows 1-4)
            $writer->addRow(ExcelFormat::valueRow([$pay['title']], $muol(13))->setHeight(28));
            $writer->addRow(ExcelFormat::valueRow([$pay['term_title']], $muol(12))->setHeight(28));
            $writer->addRow(ExcelFormat::valueRow([$day['lunar_text'] ?? null], $muol(11))->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow([$day['solar_text'] ?? null], $muol(11))->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow(self::LECTURER_PAY_HEADERS, $header)->setHeight(42));

            foreach ($day['rows'] ?? [] as $r) {
                $s = $r['total'] === null ? $red : $plain;
                $writer->addRow((new Row([
                    ExcelFormat::valueCell(KhmerCalendar::digits($r['no']), $s['center']),
                    ExcelFormat::valueCell($r['subject'], $s['cell']),
                    ExcelFormat::valueCell($r['lecturer'] ?? '', $s['cell']),
                    ExcelFormat::valueCell($r['lecturer_code'] ?? '', $s['center']),
                    ExcelFormat::valueCell($r['papers'] ?? '', $s['center']),
                    ExcelFormat::valueCell($r['price'] ?? '', $s['money']),
                    ExcelFormat::valueCell($r['total'] ?? '', $s['bold_money']),
                    ExcelFormat::valueCell($r['note'] ?? ($r['papers'] === null ? 'Attendance not saved' : ($r['price'] === null ? 'No price' : '')), $s['cell']),
                ]))->setHeight(24));
            }
            if ($day && count($day['rows']) === 0) {
                $writer->addRow(ExcelFormat::valueRow(['No exams with a lecturer on this day.'], $plain['center'])->setHeight(24));
            }
            if ($day) {
                $writer->addRow((new Row([
                    ExcelFormat::valueCell('សរុប', $totalLabel),
                    ExcelFormat::valueCell('', $totalLabel), ExcelFormat::valueCell('', $totalLabel), ExcelFormat::valueCell('', $totalLabel),
                    ExcelFormat::valueCell($day['papers'], $totalNumber),
                    ExcelFormat::valueCell('', $totalLabel),
                    ExcelFormat::valueCell($day['amount'], $totalMoney),
                    ExcelFormat::valueCell('', $totalLabel),
                ]))->setHeight(26));
            }

            // Footer: the signature blocks that are filled in; the date lines on the right belong to the preparer.
            $blank = 'ថ្ងៃ          ទី          ខែ          ឆ្នាំ២០';
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(12));
            $writer->addRow(ExcelFormat::valueRow($at(4, $day['lunar_text'] ?? null), $dateRight)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($at(4, $day['solar_text'] ?? null), $dateRight)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'heading')), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'position')), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_map(fn ($s) => $s['date_line'] ? $blank : null, $signers)), $blankDate)->setHeight(22));
            foreach ([1, 2, 3] as $_) {
                $writer->addRow(ExcelFormat::valueRow([])->setHeight(20));
            }
            $writer->addRow(ExcelFormat::valueRow($footerRow(array_column($signers, 'name')), $muol(10))->setHeight(26));
        }
        $writer->close();
        $this->addLogo($path, $count);
    }

    /** Column widths (characters) of the attendance sheet, A..I. Fixed: long names never resize or shrink a column. */
    private const ATT_WIDTHS = [6, 26, 28, 9, 13, 40, 28, 20, 16];

    private const ATT_HEADERS = ['ល.រ', 'គោត្តនាម-នាម', 'អក្សរឡាតាំង', 'ភេទ', 'អត្តលេខ', 'មុខវិជ្ជាប្រឡង', 'សាស្ត្រាចារ្យ', 'ហត្ថលេខា', 'ផ្សេងៗ'];

    /**
     * Attendance list: one sheet per room + day + time, laid out like the registrar's paper form
     * (logo, Khmer headings, room and time, then No / Khmer name / Latin name / gender / ID / subject /
     * lecturer / signature / remarks). Column widths and row heights are fixed.
     */
    public function writeAttendanceXlsx(string $path, ExamPeriod $period, Collection $rows): void
    {
        $groups = $rows->groupBy(fn ($r) => $r['date'].'|'.$r['start_time'].'|'.$r['room_id'])
            ->sortKeys()->values();

        $students = DB::table('students')->whereIn('student_code', $rows->pluck('student_code')->unique()->all())
            ->orderBy('id')->get(['student_code', 'name_kh', 'name_en', 'gender'])->unique('student_code')->keyBy('student_code');

        $lunar = fn (string $date) => $this->calendar->lunarText($date);
        $options = ExcelFormat::options();
        $options->setPageSetup(new PageSetup(PageOrientation::LANDSCAPE, PaperSize::A4, 0, 1));
        $lastCol = count(self::ATT_WIDTHS) - 1;
        $count = max(1, $groups->count());
        for ($i = 0; $i < $count; $i++) {
            $options->mergeCells(6, 1, $lastCol, 1, $i);
            $options->mergeCells(6, 2, $lastCol, 2, $i);
            foreach ([5, 6, 7, 8] as $r) {
                $options->mergeCells(0, $r, $lastCol, $r, $i);
            }
        }

        $thin = fn (string $side) => new BorderPart($side, Color::BLACK, Border::WIDTH_THIN, Border::STYLE_SOLID);
        $box = new Border($thin(Border::TOP), $thin(Border::RIGHT), $thin(Border::BOTTOM), $thin(Border::LEFT));
        $base = fn () => (new Style)->setFontName(ExcelFormat::FONT)->setFontSize(11)->setShouldWrapText(false)
            ->setShouldShrinkToFit(false)->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn () => $base()->setFontBold()->setFontSize(14)->setCellAlignment(CellAlignment::CENTER);
        $header = $base()->setFontBold()->setBackgroundColor('C6EFCE')->setBorder($box)->setCellAlignment(CellAlignment::CENTER);
        $cell = $base()->setBorder($box);
        $center = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER);

        $writer = new XlsxWriter($options);
        $writer->openToFile($path);
        $names = [];
        foreach ($groups->isEmpty() ? [collect()] : $groups as $i => $group) {
            if ($i > 0) {
                $writer->addNewSheetAndMakeItCurrent();
            }
            $sheet = $writer->getCurrentSheet();
            foreach (self::ATT_WIDTHS as $col => $w) {
                $sheet->setColumnWidth($w, $col + 1); // columns are 1-based here
            }
            $first = $group->first();
            $name = $first ? $first['room'].' '.substr($first['date'], 5).' '.str_replace(':', '.', $first['start_time']) : 'Attendance';
            $name = mb_substr(preg_replace('/[\\\\\/?*\[\]:]/', '-', $name), 0, 28);
            $names[$name] = ($names[$name] ?? 0) + 1;
            $sheet->setName($names[$name] > 1 ? $name.' ('.$names[$name].')' : $name);

            $pad = fn (array $cells) => array_pad($cells, count(self::ATT_WIDTHS), null);
            $right = $base()->setFontBold()->setFontSize(11)->setCellAlignment(CellAlignment::CENTER);
            // Rows 1-4: logo on the left (added after saving), country heading on the right.
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, null, null, 'ព្រះរាជាណាចក្រកម្ពុជា']), $right)->setHeight(27));
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, null, null, 'ជាតិ សាសនា ព្រះមហាក្សត្រ']), $right)->setHeight(27));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(27));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(27));

            preg_match('/លើកទី\s*([0-9០-៩]+)/u', $period->title, $m);
            $title = isset($m[1]) ? 'បញ្ជីរាយនាមនិស្សិតប្រឡងសងលើកទី'.KhmerCalendar::digits(str_pad(strtr($m[1], ['០' => '0', '១' => '1', '២' => '2', '៣' => '3', '៤' => '4', '៥' => '5', '៦' => '6', '៧' => '7', '៨' => '8', '៩' => '9']), 2, '0', STR_PAD_LEFT)) : $period->title;
            foreach ([$title, $period->term_title, $first ? $lunar($first['date']) : null, $first ? $this->calendar->solarText($first['date']) : null] as $line) {
                $writer->addRow(ExcelFormat::valueRow([$line], $muol())->setHeight(30));
            }

            $time = $first ? implode(' ដល់ ', array_map(fn ($t) => ltrim($t, '0') ?: '0', explode(' - ', $first['time']))) : '';
            $time = preg_replace('/(^|\s)0(\d:)/', '$1$2', $time);
            $info = $base()->setFontBold();
            $writer->addRow(ExcelFormat::valueRow($pad(['បន្ទប់៖', $first['room'] ?? '', null, null, null, null, null, 'ម៉ោងប្រឡង៖', $time]), $info)->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow(self::ATT_HEADERS, $header)->setHeight(30));

            foreach ($group->sortBy('seat')->values() as $n => $r) {
                $s = $students->get($r['student_code']);
                $writer->addRow(ExcelFormat::valueRow([
                    $n + 1,
                    $s->name_kh ?? '',
                    $s->name_en ?? $r['full_name'],
                    match ($s->gender ?? null) { 'M' => 'Male', 'F' => 'Female', default => '' },
                    $r['student_code'],
                    $r['subject'],
                    $r['lecturer'] ?? '',
                    '',
                    $r['added_after_lock'] ? 'Added after lock' : '',
                ], $cell)->setHeight(24));
            }
        }
        $writer->close();
        $this->addLogo($path, max(1, $groups->count()));
    }

    /** Column widths (characters) of the room door list, A..H. */
    private const ROOM_WIDTHS = [7, 11, 24, 7, 26, 18, 11, 10];

    private const ROOM_HEADERS = ['លេខតុ', 'អត្តលេខ', 'នាម-គោត្តនាម', 'ជំនាន់', 'មុខវិជ្ជាប្រឡង', 'សាស្ត្រាចារ្យ', 'ហត្ថលេខា', 'ផ្សេងៗ'];

    /**
     * Room door list: one sheet per room + day + time, laid out like the printed page (logo, Khmer headings,
     * room and time, students in seat order, head count, then the signature block with the exam stamp).
     * A4 portrait, 0.25 in margins, fitted to one page wide.
     */
    public function writeRoomXlsx(string $path, ExamPeriod $period, Collection $rows): void
    {
        $groups = $rows->groupBy(fn ($r) => $r['date'].'|'.$r['start_time'].'|'.$r['room_id'])->sortKeys()->values();
        $days = ExamDay::query()->whereIn('id', $rows->pluck('day_id')->unique()->all())->get()->keyBy('id');
        $lunar = fn (?array $r) => $r ? (($days[$r['day_id']] ?? null)?->lunar_date_text ?: $this->calendar->lunarText($r['date'])) : null;

        $options = ExcelFormat::options();
        $options->setPageSetup(new PageSetup(PageOrientation::PORTRAIT, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.25, 0.25, 0.25, 0.25, 0, 0));
        $lastCol = count(self::ROOM_WIDTHS) - 1;
        $count = max(1, $groups->count());
        // Rows (1-based): 1-2 country heading, 3-4 logo space, 5-8 titles, 9 room/time, 10 table header, then students.
        // Students fill rows 11..10+n, head count is 11+n, a blank row, then the footer starts at 13+n.
        $footerRow = fn (int $i) => 13 + ($groups[$i] ?? collect())->count();
        for ($i = 0; $i < $count; $i++) {
            $options->mergeCells(5, 1, $lastCol, 1, $i);
            $options->mergeCells(5, 2, $lastCol, 2, $i);
            foreach ([5, 6, 7, 8] as $r) {
                $options->mergeCells(0, $r, $lastCol, $r, $i);
            }
            $options->mergeCells(0, 9, 2, 9, $i);
            $options->mergeCells(5, 9, $lastCol, 9, $i);
            $total = 11 + ($groups[$i] ?? collect())->count();
            $options->mergeCells(0, $total, $lastCol, $total, $i);
            $f = $footerRow($i);
            $options->mergeCells(5, $f, $lastCol, $f, $i);
            $options->mergeCells(5, $f + 1, $lastCol, $f + 1, $i);
            $options->mergeCells(0, $f + 2, 2, $f + 2, $i);
            $options->mergeCells(5, $f + 2, $lastCol, $f + 2, $i);
        }

        $thin = fn (string $side) => new BorderPart($side, Color::BLACK, Border::WIDTH_THIN, Border::STYLE_SOLID);
        $box = new Border($thin(Border::TOP), $thin(Border::RIGHT), $thin(Border::BOTTOM), $thin(Border::LEFT));
        $base = fn () => (new Style)->setFontName(ExcelFormat::FONT)->setFontSize(10)->setShouldWrapText(false)
            ->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn (int $size) => $base()->setFontBold()->setFontSize($size)->setCellAlignment(CellAlignment::CENTER);
        $header = $base()->setFontBold()->setBackgroundColor('C0EFC9')->setBorder($box)->setCellAlignment(CellAlignment::CENTER);
        $cell = $base()->setBorder($box)->setShouldShrinkToFit(true);
        $center = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER);
        $centerBold = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER)->setFontBold();
        $plainCenter = $base()->setCellAlignment(CellAlignment::CENTER);
        $pad = fn (array $cells) => array_pad($cells, count(self::ROOM_WIDTHS), null);

        $writer = new XlsxWriter($options);
        $writer->openToFile($path);
        $names = [];
        $stamps = [];
        foreach ($groups->isEmpty() ? [collect()] : $groups as $i => $group) {
            if ($i > 0) {
                $writer->addNewSheetAndMakeItCurrent();
            }
            $sheet = $writer->getCurrentSheet();
            foreach (self::ROOM_WIDTHS as $col => $w) {
                $sheet->setColumnWidth($w, $col + 1);
            }
            $sorted = $group->sortBy('seat')->values();
            $first = $sorted->first();
            $name = $first ? $first['room'].' '.substr($first['date'], 5).' '.str_replace(':', '.', $first['start_time']) : 'Room';
            $name = mb_substr(preg_replace('/[\\\\\/?*\[\]:]/', '-', $name), 0, 28);
            $names[$name] = ($names[$name] ?? 0) + 1;
            $sheet->setName($names[$name] > 1 ? $name.' ('.$names[$name].')' : $name);

            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, null, 'ព្រះរាជាណាចក្រកម្ពុជា']), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, null, 'ជាតិ សាសនា ព្រះមហាក្សត្រ']), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(24));

            $solar = $first ? $this->calendar->solarText($first['date']) : null;
            foreach (['បញ្ជីរាយនាមនិស្សិត'.$period->title, $period->term_title, $lunar($first), $solar] as $line) {
                $writer->addRow(ExcelFormat::valueRow([$line], $muol(12))->setHeight(28));
            }

            [$from, $to] = array_pad($first ? preg_split('/\s*[-–]\s*/u', $first['time']) : [''], 2, null);
            $writer->addRow(ExcelFormat::valueRow($pad([
                'បន្ទប់៖ '.($first['room'] ?? ''), null, null, null, null, 'ម៉ោងប្រឡង៖ '.($to ? "$from ដល់ $to" : $from),
            ]), $base()->setFontBold())->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow(self::ROOM_HEADERS, $header)->setHeight(26));

            foreach ($sorted as $r) {
                $writer->addRow((new Row([
                    ExcelFormat::valueCell($r['seat'], $centerBold),
                    ExcelFormat::valueCell($r['student_code'], $center),
                    ExcelFormat::valueCell($r['full_name'], $cell),
                    ExcelFormat::valueCell($r['batch'] ?? '', $center),
                    ExcelFormat::valueCell($r['subject'], $cell),
                    ExcelFormat::valueCell($r['lecturer'] ?? '', $cell),
                    ExcelFormat::valueCell('', $cell),
                    ExcelFormat::valueCell('', $cell),
                ]))->setHeight(24));
            }

            $women = $sorted->where('gender', 'F')->count();
            $writer->addRow(ExcelFormat::valueRow(['ចំនួនសរុប៖ '.KhmerCalendar::digits($sorted->count()).' នាក់ ក្នុងនោះស្រី '.KhmerCalendar::digits($women).' នាក់'], $base())->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(10));
            // Footer: date lines on the right; ហត្ថលេខាអនុរក្ស level with កិច្ចការប្រឡង; stamp below (added after saving).
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, null, $lunar($first)]), $plainCenter)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, null, $solar ? 'រាជធានីភ្នំពេញ, '.str_replace('ត្រូវនឹង', '', $solar) : null]), $plainCenter)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($pad(['ហត្ថលេខាអនុរក្ស', null, null, null, null, 'កិច្ចការប្រឡង']), $muol(10))->setHeight(24));
            for ($k = 0; $k < 4; $k++) {
                $writer->addRow(ExcelFormat::valueRow([])->setHeight(18));
            }
            $stamps[$i + 1] = $footerRow($i) + 2; // 0-based row just below កិច្ចការប្រឡង
        }
        $writer->close();
        $this->addLogo($path, $count, $stamps);
    }

    /** Column widths (characters) of the score list, A..G. */
    private const SCORE_WIDTHS = [6, 22, 11, 25, 18, 15, 15];

    private const SCORE_HEADERS = ['ល.រ', 'គោត្តនាម-នាម', 'អត្តលេខ', 'មុខវិជ្ជាប្រឡង', 'សាស្ត្រាចារ្យ', 'ពិន្ទុ', 'ផ្សេងៗ'];

    /** Note 5 under the score list, in red: a late score list earns no grading fee. Same text as the print view. */
    private const LATE_SCORE_WARNING = 'សូមគោរពជម្រាបជូនសាស្រ្តាចារ្យថា ការប្រគល់បញ្ជីពិន្ទុហួសកាលកំណត់របស់ការិយាល័យប្រឡង នឹងមិនទទួលបានប្រាក់កម្រៃកំណែកិច្ចការឡើយ។';

    /** Notes 1-3 and 6-7 under the score list; note 4 is the period's saved deadline and note 5 the late warning. */
    private const SCORE_NOTES = [
        'ពិន្ទុសម្រាប់កិច្ចការនីមួយៗគឺ ១០០/១០០ (Score must be 100/100)',
        'សូមគោរពអញ្ជើញសាស្ត្រាចារ្យមេត្តាពិនិត្យ និងចុះហត្ថលេខាពេលរួចរាល់ (Please Signature Score List After Done)',
        "ចំពោះករណីដែលមិនមានឯកសារកិច្ចការរបស់និស្សិត សូមសាស្ត្រាចារ្យមេត្តាទុកចន្លោះ (If don't see any student paper exam, Please Leave it Blank)",
        'សូមគោរពសាស្ត្រាចារ្យមេត្តារៀបចំវិញ្ញាសាតាមលំដាប់នៃបញ្ជីឈ្មោះ (ភ្ជាប់ជូន) (Please Sort List A-Z)',
        'សូមគោរពសាស្ត្រាចារ្យមេត្តាចុះហត្ថលេខាលើក្រដាសកំណែពិន្ទុជាមួយនិងឈ្មោះ (Please sign with Name on score list)',
    ];

    /**
     * Score list for the lecturers: one sheet per subject + lecturer + room + time, laid out like the printed
     * page (logo, Khmer headings, lecturer / subject / time / room, students A-Z with a red "/100" score column,
     * head count, notes with the deadline in red, then three signature blocks and the exam stamp).
     * A4 portrait, 0.25 in margins, fitted to one page wide.
     */
    public function writeScoreXlsx(string $path, ExamPeriod $period, Collection $rows): void
    {
        // Sheets follow the schedule, like the printed score lists and packet labels: exam day, then room
        // (natural order, so 104 before 1001), then start time.
        $groups = $rows->groupBy('section_id')
            ->sort(function ($a, $b) {
                $x = $a->first();
                $y = $b->first();

                // Same order as the printed labels and score lists: Room → Time (day, then start)
                // → Subject → Lecturer.
                return strnatcasecmp((string) $x['room'], (string) $y['room'])
                    ?: strcmp($x['date'], $y['date'])
                    ?: strcmp($x['start_time'], $y['start_time'])
                    ?: strnatcasecmp((string) $x['subject'], (string) $y['subject'])
                    ?: strnatcasecmp((string) $x['lecturer'], (string) $y['lecturer']);
            })
            ->values();
        $days = ExamDay::query()->whereIn('id', $rows->pluck('day_id')->unique()->all())->get()->keyBy('id');
        $lunar = fn (?array $r) => $r ? (($days[$r['day_id']] ?? null)?->lunar_date_text ?: $this->calendar->lunarText($r['date'])) : null;
        // "13:00" -> "1:00", as written on the printed list.
        $clock = fn (string $t) => (((int) substr($t, 0, 2)) % 12 ?: 12).substr($t, 2, 3);

        $options = ExcelFormat::options();
        $options->setPageSetup(new PageSetup(PageOrientation::PORTRAIT, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.25, 0.25, 0.25, 0.25, 0, 0));
        $lastCol = count(self::SCORE_WIDTHS) - 1;
        $count = max(1, $groups->count());
        // Rows (1-based): 1-2 country heading, 3-4 logo space, 5-8 titles, 9-10 lecturer/subject and time/room,
        // 11 table header, students 12..11+n, head count 12+n, blank, ចំណាំ 14+n, notes 15+n..20+n,
        // date lines 21+n and 22+n, signature heading + position 23+n, signing space 24+n..27+n, names 28+n.
        $n = fn (int $i) => ($groups[$i] ?? collect())->count();
        $blocks = $this->scoreSignBlocks($period);
        for ($i = 0; $i < $count; $i++) {
            $options->mergeCells(4, 1, $lastCol, 1, $i);
            $options->mergeCells(4, 2, $lastCol, 2, $i);
            foreach ([5, 6, 7, 8] as $r) {
                $options->mergeCells(0, $r, $lastCol, $r, $i);
            }
            foreach ([9, 10] as $r) {
                $options->mergeCells(0, $r, 2, $r, $i);
                $options->mergeCells(4, $r, $lastCol, $r, $i);
            }
            $options->mergeCells(0, 12 + $n($i), $lastCol, 12 + $n($i), $i);
            for ($r = 14; $r <= 20; $r++) {
                $options->mergeCells(0, $r + $n($i), $lastCol, $r + $n($i), $i);
            }
            $options->mergeCells(4, 21 + $n($i), $lastCol, 21 + $n($i), $i);
            $options->mergeCells(4, 22 + $n($i), $lastCol, 22 + $n($i), $i);
            foreach ($blocks as $b) {
                [$c1, $c2] = $b['cols'];
                if ($c2 > $c1) {
                    $options->mergeCells($c1, 23 + $n($i), $c2, 23 + $n($i), $i);
                    $options->mergeCells($c1, 28 + $n($i), $c2, 28 + $n($i), $i);
                }
            }
        }
        // One row of cells A..G holding each block's text in its first column.
        $blockRow = function (callable $text) use ($blocks) {
            $cells = array_fill(0, count(self::SCORE_WIDTHS), null);
            foreach ($blocks as $b) {
                $cells[$b['cols'][0]] = $text($b['signer']) ?: null;
            }

            return $cells;
        };
        $stampBlock = collect($blocks)->firstWhere('stamp', true);

        $thin = fn (string $side) => new BorderPart($side, Color::BLACK, Border::WIDTH_THIN, Border::STYLE_SOLID);
        $box = new Border($thin(Border::TOP), $thin(Border::RIGHT), $thin(Border::BOTTOM), $thin(Border::LEFT));
        $base = fn () => (new Style)->setFontName(ExcelFormat::FONT)->setFontSize(10)->setShouldWrapText(false)
            ->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn (int $size) => $base()->setFontBold()->setFontSize($size)->setCellAlignment(CellAlignment::CENTER);
        $header = $base()->setFontBold()->setBackgroundColor('C0EFC9')->setBorder($box)->setCellAlignment(CellAlignment::CENTER);
        $cell = $base()->setBorder($box)->setShouldShrinkToFit(true);
        $center = $base()->setBorder($box)->setCellAlignment(CellAlignment::CENTER);
        $score = $base()->setBorder($box)->setCellAlignment(CellAlignment::RIGHT)->setFontColor('C00000')->setFontSize(12);
        $note = fn (bool $red) => $red
            ? $base()->setFontSize(9)->setShouldWrapText(true)->setFontBold()->setFontColor('C00000')
            : $base()->setFontSize(9)->setShouldWrapText(true);
        $plainCenter = $base()->setCellAlignment(CellAlignment::CENTER);
        $pad = fn (array $cells) => array_pad($cells, count(self::SCORE_WIDTHS), null);

        $notes = self::SCORE_NOTES;
        // Notes 4 and 5, both in red: the saved deadline, then the warning that a late score list earns no grading fee.
        array_splice($notes, 3, 0, [
            'សូមគោរពសាស្ត្រាចារ្យមេត្តាសម្របសម្រួលប្រគល់ត្រឡប់មកវិញនៅ '
                .($period->score_due_text ?: '....................................').' (Deadline Return)',
            self::LATE_SCORE_WARNING.' (Late Return, No Grading Fee)',
        ]);
        $redNotes = [3, 4];

        $writer = new XlsxWriter($options);
        $writer->openToFile($path);
        $names = [];
        $stamps = [];
        foreach ($groups->isEmpty() ? [collect()] : $groups as $i => $group) {
            if ($i > 0) {
                $writer->addNewSheetAndMakeItCurrent();
            }
            $sheet = $writer->getCurrentSheet();
            foreach (self::SCORE_WIDTHS as $col => $w) {
                $sheet->setColumnWidth($w, $col + 1);
            }
            $sorted = $group->sortBy('full_name', SORT_NATURAL | SORT_FLAG_CASE)->values();
            $first = $sorted->first();
            $name = $first ? $first['room'].' '.substr($first['date'], 5).' '.str_replace(':', '.', $first['start_time']) : 'Score list';
            $name = mb_substr(preg_replace('/[\\\\\/?*\[\]:]/', '-', $name), 0, 26);
            $names[$name] = ($names[$name] ?? 0) + 1;
            $sheet->setName($names[$name] > 1 ? $name.' ('.$names[$name].')' : $name);

            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, 'ព្រះរាជាណាចក្រកម្ពុជា']), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, 'ជាតិ សាសនា ព្រះមហាក្សត្រ']), $muol(10))->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(24));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(24));

            $solar = $first ? $this->calendar->solarText($first['date']) : null;
            foreach (['បញ្ជីរាយនាមនិស្សិត'.$period->title, $period->term_title, $lunar($first), $solar] as $line) {
                $writer->addRow(ExcelFormat::valueRow([$line], $muol(12))->setHeight(28));
            }

            [$from, $to] = array_pad($first ? preg_split('/\s*[-–]\s*/u', $first['time']) : [''], 2, null);
            $time = $to ? $clock($from).' ដល់ '.$clock($to) : $from;
            $right = $base()->setCellAlignment(CellAlignment::RIGHT);
            $writer->addRow((new Row([
                ExcelFormat::valueCell('សាស្ត្រាចារ្យ៖ '.($first['lecturer'] ?? ''), $base()), ExcelFormat::valueCell(null), ExcelFormat::valueCell(null), ExcelFormat::valueCell(null),
                ExcelFormat::valueCell('ម៉ោងប្រឡង៖ '.$time, $right), ExcelFormat::valueCell(null), ExcelFormat::valueCell(null),
            ]))->setHeight(22));
            $writer->addRow((new Row([
                ExcelFormat::valueCell('មុខវិជ្ជា៖ '.($first['subject'] ?? ''), $base()), ExcelFormat::valueCell(null), ExcelFormat::valueCell(null), ExcelFormat::valueCell(null),
                ExcelFormat::valueCell('បន្ទប់ប្រឡង៖ '.($first['room'] ?? ''), $right), ExcelFormat::valueCell(null), ExcelFormat::valueCell(null),
            ]))->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow(self::SCORE_HEADERS, $header)->setHeight(26));

            foreach ($sorted as $k => $r) {
                $writer->addRow((new Row([
                    ExcelFormat::valueCell($k + 1, $center),
                    ExcelFormat::valueCell($r['full_name'], $cell),
                    ExcelFormat::valueCell($r['student_code'], $center),
                    ExcelFormat::valueCell($r['subject'], $cell),
                    ExcelFormat::valueCell($r['lecturer'] ?? '', $cell),
                    ExcelFormat::valueCell('/100', $score),
                    ExcelFormat::valueCell('', $cell),
                ]))->setHeight(24));
            }

            $women = $sorted->where('gender', 'F')->count();
            $writer->addRow(ExcelFormat::valueRow(['និស្សិតសរុបចំនួន៖ '.KhmerCalendar::digits($sorted->count()).' នាក់ ក្នុងនោះស្រី '.KhmerCalendar::digits($women).' នាក់'], $base())->setHeight(22));
            $writer->addRow(ExcelFormat::valueRow([])->setHeight(10));
            $writer->addRow(ExcelFormat::valueRow(['ចំណាំ៖'], $base()->setFontBold())->setHeight(22));
            foreach ($notes as $k => $text) {
                $writer->addRow(ExcelFormat::valueRow([KhmerCalendar::digits($k + 1).'. '.$text], $note(in_array($k, $redNotes, true)))->setHeight(30));
            }

            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, $lunar($first)]), $plainCenter)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($pad([null, null, null, null, $solar ? 'រាជធានីភ្នំពេញ, '.str_replace('ត្រូវនឹង', '', $solar) : null]), $plainCenter)->setHeight(20));
            $writer->addRow(ExcelFormat::valueRow($blockRow(fn ($s) => trim($s['heading']."\n".$s['position'])),
                $muol(10)->setShouldWrapText(true)->setCellVerticalAlignment(CellVerticalAlignment::TOP))->setHeight(44));
            for ($k = 0; $k < 4; $k++) {
                $writer->addRow(ExcelFormat::valueRow([])->setHeight(18));
            }
            $writer->addRow(ExcelFormat::valueRow($blockRow(fn ($s) => $s['name']), $muol(10))->setHeight(24));
            if ($stampBlock) {
                $stamps[$i + 1] = 23 + $sorted->count(); // 0-based row just below the signature headings
            }
        }
        $writer->close();
        // Stamp centred under the right block. Column width in pixels ≈ characters × 7 + 5; 1 px = 9525 EMU;
        // the stamp is 1918335 EMU wide.
        [$c1, $c2] = $stampBlock['cols'] ?? [4, 6];
        $spanEmu = array_sum(array_map(fn ($w) => ($w * 7 + 5) * 9525, array_slice(self::SCORE_WIDTHS, $c1, $c2 - $c1 + 1)));
        $this->addLogo($path, $count, $stamps, $c1, max(0, intdiv($spanEmu - 1918335, 2)));
    }

    /**
     * Puts the university logo in the top-left corner (rows 1-4) of every sheet, and optionally the exam stamp
     * at the given 0-based row ([sheet number => row]) and column (default F); the writer library cannot do
     * images itself.
     */
    private function addLogo(string $path, int $sheets, array $stamps = [], int $stampCol = 5, int $stampColOffset = 381000): void
    {
        $logo = resource_path('exports/logo_wu.png');
        $stamp = resource_path('exports/stamp-exam.png');
        $zip = new \ZipArchive;
        if (! is_file($logo) || $zip->open($path) !== true) {
            return;
        }
        $zip->addFile($logo, 'xl/media/logo_wu.png');
        if ($stamps && is_file($stamp)) {
            $zip->addFile($stamp, 'xl/media/stamp-exam.png');
        } else {
            $stamps = [];
        }
        $pic = fn (int $id, string $rId, int $col, int $colOff, int $row, int $rowOff, int $cx, int $cy) => '<xdr:oneCellAnchor><xdr:from><xdr:col>'.$col.'</xdr:col><xdr:colOff>'.$colOff.'</xdr:colOff><xdr:row>'.$row.'</xdr:row><xdr:rowOff>'.$rowOff.'</xdr:rowOff></xdr:from><xdr:ext cx="'.$cx.'" cy="'.$cy.'"/>'
            .'<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="'.$id.'" name="Picture '.$id.'"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
            .'<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="'.$rId.'"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
            .'<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'.$cx.'" cy="'.$cy.'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor>';
        $types = $zip->getFromName('[Content_Types].xml');
        $overrides = '';
        for ($i = 1; $i <= $sheets; $i++) {
            $overrides .= '<Override PartName="/xl/drawings/drawing'.$i.'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';
            $pics = $pic(2, 'rId1', 0, 285750, 0, 95250, 857250, 1200150);
            $imageRels = '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo_wu.png"/>';
            if (isset($stamps[$i])) {
                // 84 px tall like the printed page (597 x 249 source), roughly centred under កិច្ចការប្រឡង.
                $pics .= $pic(3, 'rId2', $stampCol, $stampColOffset, $stamps[$i], 38100, 1918335, 800100);
                $imageRels .= '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/stamp-exam.png"/>';
            }
            $zip->addFromString("xl/drawings/drawing$i.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                .$pics.'</xdr:wsDr>');
            $zip->addFromString("xl/drawings/_rels/drawing$i.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'.$imageRels.'</Relationships>');

            $relName = "xl/worksheets/_rels/sheet$i.xml.rels";
            $drawingRel = '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing'.$i.'.xml"/>';
            $rels = $zip->getFromName($relName);
            $zip->addFromString($relName, $rels
                ? str_replace('</Relationships>', $drawingRel.'</Relationships>', $rels)
                : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'.$drawingRel.'</Relationships>');

            $xml = $zip->getFromName("xl/worksheets/sheet$i.xml");
            if ($xml !== false) {
                if (! str_contains($xml, 'xmlns:r=')) {
                    $xml = preg_replace('/<worksheet\b/', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', $xml, 1);
                }
                $tag = '<drawing r:id="rIdLogo"/>';
                $xml = preg_match('/<(legacyDrawing|tableParts|extLst)\b/', $xml)
                    ? preg_replace('/<(legacyDrawing|tableParts|extLst)\b/', $tag.'<$1', $xml, 1)
                    : str_replace('</worksheet>', $tag.'</worksheet>', $xml);
                $zip->addFromString("xl/worksheets/sheet$i.xml", $xml);
            }
        }
        $png = str_contains($types, 'Extension="png"') ? '' : '<Default Extension="png" ContentType="image/png"/>';
        $zip->addFromString('[Content_Types].xml', str_replace('</Types>', $png.$overrides.'</Types>', $types));
        $zip->close();
    }

    public const ROSTER_HEADERS =['ល.រ', 'ឈ្មោះវិញ្ញាសា', 'ឈ្មោះសាស្ត្រាចារ្យ', 'លេខបន្ទប់', 'ម៉ោងប្រឡង', 'ចំនួនសន្លឹកកិច្ចការ', "អត្តលេខ\nសាស្ត្រាចារ្យ",
        'ហត្ថលេខាទទួល', 'កាលបរិច្ឆេទទទួល', 'ហត្ថលេខាប្រគល់', 'កាលបរិច្ឆេទប្រគល់', 'ចំនួនកិច្ចការប្រឡងទទួលបាន', 'ផ្សេងៗ'];

    private function writeXlsx(string $path, string $sheet, array $headers, iterable $rows): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $table = ExcelSheet::first($writer, $sheet)->header($headers);
        foreach ($rows as $row) {
            $table->row($row);
        }
        $table->finish();
        $writer->close();
    }

    private function sectionInfo(ExamSection $s): array
    {
        return [
            'id' => $s->id,
            'day_id' => $s->exam_day_id,
            'date' => $s->day->exam_date->toDateString(),
            'time_slot_id' => $s->exam_time_slot_id,
            'time' => $s->timeSlot->label(),
            'start_time' => substr($s->timeSlot->start_time, 0, 5),
            'room_id' => $s->exam_room_id,
            'room' => $s->room->code,
            'subject_id' => $s->exam_subject_id,
            'subject' => $s->subject->name_en,
            'lecturer_id' => $s->lecturer_id,
            'lecturer' => $s->lecturer?->name_en,
            'lecturer_kh' => $s->lecturer?->name_kh,
            'lecturer_code' => $s->lecturer?->code,
        ];
    }

    /** Subject A-Z, then lecturer A-Z, case-insensitive. Sections without a lecturer sort last. */
    private function subjectLecturerKey(string $subject, ?string $lecturer): string
    {
        return mb_strtolower($subject)."\u{0}".($lecturer === null ? "\u{FFFF}" : mb_strtolower($lecturer));
    }
}
