<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamDay;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSection;
use App\Models\Exam\ExamTimeSlot;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Border;
use OpenSpout\Common\Entity\Style\BorderPart;
use OpenSpout\Common\Entity\Style\CellAlignment;
use OpenSpout\Common\Entity\Style\CellVerticalAlignment;
use OpenSpout\Common\Entity\Style\Color;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Options as XlsxOptions;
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
        $rooms = ExamRoom::query()->where(fn ($q) => $q->where('is_active', true)->orWhereIn('id', $usedRoomIds))->ordered()->get();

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
            ->with(['candidate', 'section.subject', 'section.lecturer', 'section.room', 'section.day', 'section.timeSlot'])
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
                'added_after_lock' => $a->added_after_lock,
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

    /** Every section of a day (or the period), for the attendance picker. */
    public function sections(ExamPeriod $period, ?int $dayId = null): Collection
    {
        return ExamSection::where('exam_period_id', $period->id)
            ->when($dayId, fn ($q) => $q->where('exam_day_id', $dayId))
            ->with(['subject', 'lecturer', 'room', 'day', 'timeSlot'])
            ->withCount([
                'assignments',
                'assignments as sheets_count' => fn ($q) => $q->whereIn('attendance', ExamAssignment::SHEET_ATTENDANCE),
            ])
            ->get()
            ->map(fn (ExamSection $s) => $this->sectionInfo($s) + [
                'students' => (int) $s->assignments_count,
                'sheets' => $s->attendance_saved_at ? (int) $s->sheets_count : null,
                'attendance_saved_at' => $s->attendance_saved_at?->toIso8601String(),
            ])
            ->sort(fn ($a, $b) => [$a['date'], $a['start_time'], $a['room'], $this->subjectLecturerKey($a['subject'], $a['lecturer'])]
                <=> [$b['date'], $b['start_time'], $b['room'], $this->subjectLecturerKey($b['subject'], $b['lecturer'])])
            ->values();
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
            'days' => $days->map(function (ExamDay $day) use ($sections) {
                $rows = $sections->where('day_id', $day->id)
                    ->sort(fn ($a, $b) => [$this->subjectLecturerKey($a['subject'], $a['lecturer']), $a['start_time'], $a['room']]
                        <=> [$this->subjectLecturerKey($b['subject'], $b['lecturer']), $b['start_time'], $b['room']])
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

    public function writeRosterXlsx(string $path, array $roster): void
    {
        $writer = new XlsxWriter;
        $writer->openToFile($path);
        $bold = (new Style)->setFontBold();
        $first = true;
        foreach ($roster['days'] as $day) {
            if (! $first) {
                $writer->addNewSheetAndMakeItCurrent();
            }
            $first = false;
            $writer->getCurrentSheet()->setName($day['date']);
            foreach ([$roster['title'], $roster['term_title'], $day['lunar_text'], $day['solar_text']] as $line) {
                if ($line) {
                    $writer->addRow(Row::fromValues([$line], $bold));
                }
            }
            $writer->addRow(Row::fromValues([]));
            $writer->addRow(Row::fromValues(self::ROSTER_HEADERS, $bold));
            foreach ($day['rows'] as $r) {
                $writer->addRow(Row::fromValues([
                    KhmerCalendar::digits($r['no']), $r['subject'], $r['lecturer'], $r['room'], $r['time'], $r['sheets'], $r['lecturer_code'],
                    null, null, null, null, null, null,
                ]));
            }
        }
        if ($first) {
            $writer->addRow(Row::fromValues(self::ROSTER_HEADERS, $bold));
        }
        $writer->close();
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
        $options = new XlsxOptions;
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
        $base = fn () => (new Style)->setFontName('Khmer OS Battambang')->setFontSize(11)->setShouldWrapText(false)
            ->setShouldShrinkToFit(false)->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
        $muol = fn () => $base()->setFontName('Khmer OS Muol Light')->setFontSize(14)->setCellAlignment(CellAlignment::CENTER);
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
            $right = $base()->setFontName('Khmer OS Muol Light')->setFontSize(11)->setCellAlignment(CellAlignment::CENTER);
            // Rows 1-4: logo on the left (added after saving), country heading on the right.
            $writer->addRow(Row::fromValues($pad([null, null, null, null, null, null, 'ព្រះរាជាណាចក្រកម្ពុជា']), $right)->setHeight(27));
            $writer->addRow(Row::fromValues($pad([null, null, null, null, null, null, 'ជាតិ សាសនា ព្រះមហាក្សត្រ']), $right)->setHeight(27));
            $writer->addRow(Row::fromValues([])->setHeight(27));
            $writer->addRow(Row::fromValues([])->setHeight(27));

            preg_match('/លើកទី\s*([0-9០-៩]+)/u', $period->title, $m);
            $title = isset($m[1]) ? 'បញ្ជីរាយនាមនិស្សិតប្រឡងសងលើកទី'.KhmerCalendar::digits(str_pad(strtr($m[1], ['០' => '0', '១' => '1', '២' => '2', '៣' => '3', '៤' => '4', '៥' => '5', '៦' => '6', '៧' => '7', '៨' => '8', '៩' => '9']), 2, '0', STR_PAD_LEFT)) : $period->title;
            foreach ([$title, $period->term_title, $first ? $lunar($first['date']) : null, $first ? $this->calendar->solarText($first['date']) : null] as $line) {
                $writer->addRow(Row::fromValues([$line], $muol())->setHeight(30));
            }

            $time = $first ? implode(' ដល់ ', array_map(fn ($t) => ltrim($t, '0') ?: '0', explode(' - ', $first['time']))) : '';
            $time = preg_replace('/(^|\s)0(\d:)/', '$1$2', $time);
            $info = $base()->setFontBold();
            $writer->addRow(Row::fromValues($pad(['បន្ទប់៖', $first['room'] ?? '', null, null, null, null, null, 'ម៉ោងប្រឡង៖', $time]), $info)->setHeight(24));
            $writer->addRow(Row::fromValues(self::ATT_HEADERS, $header)->setHeight(30));

            foreach ($group->sortBy('seat')->values() as $n => $r) {
                $s = $students->get($r['student_code']);
                $writer->addRow(Row::fromValues([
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

    /** Puts the university logo in the top-left corner (rows 1-4) of every sheet; the writer library cannot do images itself. */
    private function addLogo(string $path, int $sheets): void
    {
        $logo = resource_path('exports/logo_wu.png');
        $zip = new \ZipArchive;
        if (! is_file($logo) || $zip->open($path) !== true) {
            return;
        }
        $zip->addFile($logo, 'xl/media/logo_wu.png');
        $types = $zip->getFromName('[Content_Types].xml');
        $overrides = '';
        for ($i = 1; $i <= $sheets; $i++) {
            $overrides .= '<Override PartName="/xl/drawings/drawing'.$i.'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/>';
            $zip->addFromString("xl/drawings/drawing$i.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                .'<xdr:oneCellAnchor><xdr:from><xdr:col>0</xdr:col><xdr:colOff>285750</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:from><xdr:ext cx="857250" cy="1200150"/>'
                .'<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
                .'<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
                .'<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="857250" cy="1200150"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>');
            $zip->addFromString("xl/drawings/_rels/drawing$i.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo_wu.png"/></Relationships>');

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

    public const ROSTER_HEADERS =['ល.រ', 'ឈ្មោះវិញ្ញាសា', 'ឈ្មោះសាស្ត្រាចារ្យ', 'លេខបន្ទប់', 'ម៉ោងប្រឡង', 'ចំនួនសន្លឹកកិច្ចការ', 'អត្តលេខសាស្ត្រាចារ្យ',
        'ហត្ថលេខាទទួល', 'កាលបរិច្ឆេទទទួល', 'ហត្ថលេខាប្រគល់', 'កាលបរិច្ឆេទប្រគល់', 'ចំនួនកិច្ចការប្រឡងទទួលបាន', 'ផ្សេងៗ'];

    private function writeXlsx(string $path, string $sheet, array $headers, iterable $rows): void
    {
        $writer = new XlsxWriter;
        $writer->openToFile($path);
        $writer->getCurrentSheet()->setName($sheet);
        $writer->addRow(Row::fromValues($headers, (new Style)->setFontBold()));
        foreach ($rows as $row) {
            $writer->addRow(Row::fromValues($row));
        }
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
