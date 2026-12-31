<?php

namespace App\Services\Attendance;

use App\Services\Exports\ExcelFormat;
use App\Models\AcademicYear;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use Carbon\Carbon;
use OpenSpout\Common\Entity\Cell\FormulaCell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\AutoFilter;
use OpenSpout\Writer\XLSX\Entity\SheetView;
use OpenSpout\Writer\XLSX\Options;
use OpenSpout\Writer\XLSX\Options\PageMargin;
use OpenSpout\Writer\XLSX\Options\PageOrientation;
use OpenSpout\Writer\XLSX\Options\PageSetup;
use OpenSpout\Writer\XLSX\Options\PaperSize;
use OpenSpout\Writer\XLSX\Writer;

/**
 * One class's "Students' Attendance Sheet" (a sheet of ClassWorkbook), in the registrar's own layout (Excel and Google Sheets):
 *
 *   rows 1-4   logo, title, academic year; KINGDOM OF CAMBODIA / Nation Religion King and the sheet version
 *   rows 5-6   faculty and major; boxes for lecturer, room, batch, year, semester, subject, shift, time
 *   rows 7-9   term start / end and make-up dates; each class date written upwards above its column
 *   row 10     Nº, Name, SEX, ID, Major, Degree, Week 1 ... Week 15, P, L, E, U, 10.00 (with filter buttons)
 *   row 12+    one row per student
 *
 * The sheet stays a working template: every mark cell has a P / L / E / U drop-down and colours itself
 * (P green, L blue, E yellow, U red), and the totals and Total Score are formulas, so a lecturer can keep
 * marking in Excel. The writer library cannot do pictures, drop-downs or colour rules, so patch() adds them
 * to the finished file, the same way ExamReports adds its logo.
 *
 * Columns: each week has (class days a week x periods a meeting) columns, enough weeks for the semester's sessions.
 * Meetings fill them in order, so Week n is the n-th teaching week (a holiday week is skipped, not left blank).
 */
class AttendanceSheetExporter
{
    use SheetParts;

    private const LEAD = ['Nº', 'Name', 'SEX', 'ID', 'Major', 'Degree'];

    /** Character widths of the lead columns (A-F), then of one mark column, the totals, score and remark. */
    private const LEAD_WIDTHS = [5.5, 28, 6.5, 9.5, 13, 12];

    private const MARK_WIDTH = 5.3;

    private const HEADER_ROW = 10;

    private const FIRST_STUDENT_ROW = 12;

    /**
     * Writes the class on the writer's current sheet.
     *
     * @return \Closure(\ZipArchive): void what to add to the finished file (ClassWorkbook runs it)
     */
    public function addSheet(Writer $writer, Options $options, AttendanceClass $class): \Closure
    {
        $class->load('campus', 'batch', 'shift', 'major.faculty', 'classGroup', 'lecturer');
        $statuses = (array) config('attendance.statuses');
        $weights = (array) config('attendance.score.weights');
        $maxScore = (float) config('attendance.score.max', 10);
        $periods = max(1, (int) $class->periods_per_meeting);
        $perWeek = max(1, count((array) $class->weekdays)) * $periods;

        // ---- Data ----
        $sessions = $class->sessions()->orderBy('date')->get(['id', 'date', 'kind', 'kind_note'])->values();
        $weeks = (int) ceil(max((int) config('attendance.sessions_per_semester'), $sessions->count() * $periods) / $perWeek);
        $markCount = $weeks * $perWeek;
        // Column slots in order: meeting i takes `periods` columns.
        $slots = array_map(fn ($i) => [
            'session' => $sessions[intdiv($i, $periods)] ?? null,
            'period' => $i % $periods + 1,
            'week' => intdiv($i, $perWeek) + 1,
        ], range(0, $markCount - 1));

        $records = AttendanceRecord::query()->whereIn('attendance_session_id', $sessions->pluck('id')->all() ?: [0])
            ->get(['attendance_session_id', 'student_id', 'period', 'status'])
            ->groupBy('student_id')
            ->map(fn ($r) => $r->mapWithKeys(fn ($x) => ["{$x->attendance_session_id}-{$x->period}" => $x->status]));
        $students = $class->students()->withTrashed()->with(['major.faculty', 'degreeType'])->orderBy('name_en')
            ->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'degree_type_id'])->values();
        $retakes = EGrade::retakeLabels($class, $students);

        // ---- Columns (0-based) ----
        $firstMark = count(self::LEAD);              // G
        $lastMark = $firstMark + $markCount - 1;
        $totalsFrom = $lastMark + 1;                 // P, L, E, U
        $scoreCol = $totalsFrom + count($statuses);
        $remarkCol = $scoreCol + 1;
        $lastCol = $remarkCol;
        // Lecturer / Room / Batch / Year / Semester boxes share the mark columns like the sheet (12/8/3/3/4 of 30).
        $boxEnds = [];
        $at = $firstMark - 1;
        foreach ([0.4, 0.267, 0.1, 0.1] as $share) {
            $at += max(1, (int) round($markCount * $share));
            $boxEnds[] = $at;
        }
        [$lecturerEnd, $roomEnd, $batchEnd, $yearEnd] = $boxEnds;

        // Thick vertical lines after Degree, after the last week, after the score (from row 5 down).
        $thickAfter = [$firstMark - 1, $lastMark, $scoreCol, $lastCol];
        $vLeft = fn (int $c) => $c === 0 || in_array($c - 1, $thickAfter, true) ? 'thick' : 'grey';
        $vRight = fn (int $c) => in_array($c, $thickAfter, true) ? 'thick' : 'grey';

        $sheet = $writer->getCurrentSheet();
        $index = $sheet->getIndex();
        foreach (self::LEAD_WIDTHS as $i => $w) {
            $sheet->setColumnWidth($w, $i + 1);
        }
        $sheet->setColumnWidthForRange(self::MARK_WIDTH, $firstMark + 1, $lastMark + 1);
        $sheet->setColumnWidthForRange(6.3, $totalsFrom + 1, $scoreCol);
        $sheet->setColumnWidth(9, $scoreCol + 1);
        $sheet->setColumnWidth(30, $remarkCol + 1);
        $options->setPageSetup(new PageSetup(PageOrientation::LANDSCAPE, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.4, 0.3, 0.4, 0.3, 0.2, 0.2));

        $sheet->setName('Attendance');
        $sheet->setSheetView((new SheetView)->setFreezeRow(self::FIRST_STUDENT_ROW)->setFreezeColumn($this->letter($firstMark))->setZoomScale(90));
        $sheet->setPrintTitleRows('$'.self::HEADER_ROW.':$'.self::HEADER_ROW);
        $sheet->setAutoFilter(new AutoFilter(0, self::HEADER_ROW, $lastCol, self::FIRST_STUDENT_ROW + max(0, $students->count() - 1)));

        $row = 0;
        $add = function (array $cells, float $height) use ($writer, &$row) {
            $writer->addRow((new Row($cells))->setHeight($height));
            $row++;
        };
        $merge = fn (int $c1, int $c2, int $r1, ?int $r2 = null) => $c2 > $c1 || ($r2 ?? $r1) > $r1 ? $options->mergeCells($c1, $r1, $c2, $r2 ?? $r1, $index) : null;
        // A full row: $texts[col] => [value, style options]; every other column gets $fill (for borders).
        $line = function (array $texts, callable $fill) use ($lastCol) {
            $cells = [];
            for ($c = 0; $c <= $lastCol; $c++) {
                [$value, $o] = $texts[$c] ?? ['', $fill($c)];
                $cells[] = $value instanceof FormulaCell ? new FormulaCell($value->getValue(), $this->style($o), null) : ExcelFormat::valueCell($value, $this->style($o));
            }

            return $cells;
        };

        // ---- Rows 1-4: logo (added by patch()), title, kingdom ----
        $academicYear = $class->academic_year_id ? AcademicYear::query()->find($class->academic_year_id)?->name_en : null;
        $headerFill = fn (int $c, bool $bottom = false) => ['b' => [null, $c === 3 ? 'medium' : null, $bottom ? 'thick' : null, null]];
        $add($line([$scoreCol => ['KINGDOM OF CAMBODIA', ['size' => 12, 'align' => 'center', 'valign' => 'bottom']]], $headerFill), 24);
        $merge($scoreCol, $lastCol, $row);
        $merge(0, 3, 1, 4);
        $add($line([$scoreCol => ['Nation Religion King', ['size' => 14, 'bold' => true, 'align' => 'center', 'valign' => 'top']]], $headerFill), 22);
        $merge($scoreCol, $lastCol, $row);
        $add($line([
            4 => ["Students' Attendance Sheet", ['size' => 26, 'bold' => true, 'color' => self::NAVY, 'align' => 'center', 'valign' => 'bottom']],
            $scoreCol => ['———❖———', ['size' => 8, 'align' => 'center', 'valign' => 'top']],
        ], $headerFill), 40);
        $merge(4, $lastMark, $row);
        $merge($scoreCol, $lastCol, $row);
        $add($line([
            4 => [$academicYear ? "Academic Year: {$academicYear}" : 'Academic Year:', ['size' => 15, 'bold' => true, 'color' => self::NAVY, 'align' => 'center', 'b' => [null, null, 'thick', null]]],
            $scoreCol => ['Version '.config('attendance.sheet_version'), ['size' => 9, 'italic' => true, 'align' => 'right', 'valign' => 'bottom', 'b' => [null, null, 'thick', null]]],
        ], fn ($c) => $headerFill($c, true)), 24);
        $merge(4, $lastMark, $row);
        $merge($scoreCol, $lastCol, $row);

        // ---- Rows 5-6: faculty / major, the class boxes; P L E U / score / remark headings down to row 9 ----
        $info = fn (string $align = 'left', int $size = 13) => ['size' => $size, 'bold' => true, 'color' => self::NAVY, 'align' => $align];
        $box = fn (int $c, bool $bottomThick) => ['b' => ['thin', $c === $lastMark ? 'thick' : 'thin', $bottomThick ? 'thick' : 'thin', $c === $firstMark ? 'thick' : 'thin']];
        $leftBlock = fn (int $c, bool $bottom) => ['b' => [null, $c === $firstMark - 1 ? 'thick' : null, $bottom ? 'thick' : null, null]];
        $headingFill = fn (int $c) => ['fill' => 'F2F2F2', 'b' => ['thin', $vRight($c), 'thin', $vLeft($c)]];
        $headings = $this->totalsHeadings($statuses);
        $fill5 = fn (int $c) => $c < $firstMark ? $leftBlock($c, false) : ($c <= $lastMark ? $box($c, false) : $headingFill($c));
        $texts = [
            0 => [$this->facultyText($class, $students), $info('left', 15) + $leftBlock(0, false)],
            $firstMark => ['Lecturer:  '.($class->lecturer->name_en ?? ''), $info() + $box($firstMark, false)],
            $lecturerEnd + 1 => ['Room:  '.($class->room ?? ''), $info('center') + $box($lecturerEnd + 1, false)],
            $roomEnd + 1 => [$this->batchText($class), $info('center') + $box($roomEnd + 1, false)],
            $batchEnd + 1 => ['Year: '.$class->year_level, $info('center') + $box($batchEnd + 1, false)],
            $yearEnd + 1 => ['Semester: '.$class->semester, $info('center') + $box($yearEnd + 1, false)],
        ];
        foreach ($headings as $i => [$text, $color]) {
            $texts[$totalsFrom + $i] = [$text, ['bold' => true, 'size' => 12, 'color' => $color, 'rotate' => 90, 'wrap' => true, 'align' => 'center'] + $headingFill($totalsFrom + $i)];
        }
        $texts[$remarkCol] = ['Lec. Remark', ['bold' => true, 'size' => 14, 'color' => self::NAVY, 'align' => 'center'] + $headingFill($remarkCol)];
        $add($line($texts, $fill5), 30);
        $merge(0, 3, $row);
        $merge($firstMark, $lecturerEnd, $row);
        $merge($lecturerEnd + 1, $roomEnd, $row);
        $merge($roomEnd + 1, $batchEnd, $row);
        $merge($batchEnd + 1, $yearEnd, $row);
        $merge($yearEnd + 1, $lastMark, $row);
        for ($c = $totalsFrom; $c <= $lastCol; $c++) {
            $merge($c, $c, 5, 9);
        }

        $fill6 = fn (int $c) => $c < $firstMark ? $leftBlock($c, true) : ($c <= $lastMark ? $box($c, true) : $headingFill($c));
        $add($line([
            0 => ['Major: '.$this->majorText($class, $students), $info('left', 15) + $leftBlock(0, true)],
            $firstMark => ['Subject: '.$class->subject, $info() + $box($firstMark, true)],
            $lecturerEnd + 1 => ['Shift: '.($class->shift?->name_en ?? ''), $info('center') + $box($lecturerEnd + 1, true)],
            $roomEnd + 1 => ['Time: '.$class->timeText(), $info('center') + $box($roomEnd + 1, true)],
        ], $fill6), 30);
        $merge(0, 3, $row);
        $merge($firstMark, $lecturerEnd, $row);
        $merge($lecturerEnd + 1, $roomEnd, $row);
        $merge($roomEnd + 1, $lastMark, $row);

        // ---- Rows 7-9: term dates on the left, one line each; the class dates written upwards ----
        $termLines = [
            ['Term Starts: '.$class->starts_on->format('F j, Y'), self::NAVY],
            ['Term Ends : '.$class->ends_on->format('F j, Y'), self::NAVY],
            [$class->makeup_starts_on ? 'Make up Class from '.$class->makeup_starts_on->format('F j, Y').' to '.($class->makeup_ends_on?->format('F j, Y') ?? '') : '', self::RED],
        ];
        $dateStyle = fn (int $c, bool $last) => ['size' => 11, 'color' => self::NAVY, 'rotate' => 90, 'align' => 'center', 'valign' => 'bottom', 'format' => 'd-mmm-yy', 'b' => ['grey', $vRight($c), $last ? 'thick' : null, $vLeft($c)]];
        foreach ($termLines as $i => [$text, $color]) {
            $last = $i === 2;
            $texts = [0 => [$text, ['size' => 14, 'color' => $color, 'align' => 'right', 'b' => [null, 'thick', $last ? 'thick' : null, null]]]];
            for ($c = 1; $c < $firstMark; $c++) {
                $texts[$c] = ['', ['b' => [null, $c === $firstMark - 1 ? 'thick' : null, $last ? 'thick' : null, null]]];
            }
            foreach ($slots as $k => $slot) {
                $date = $i === 0 && $slot['session'] ? Carbon::parse($slot['session']->date)->toDateTimeImmutable() : '';
                $kind = $slot['session']?->kindText();
                // Still a real date; Excel writes the kind of day after it.
                $changed = $kind ? ['color' => self::RED, 'fill' => self::KIND_FILL, 'bold' => true, 'size' => 10, 'format' => 'd-mmm-yy" '.$kind.'"'] : [];
                $texts[$firstMark + $k] = [$date, $changed + $dateStyle($firstMark + $k, $last)];
            }
            $add($line($texts, $headingFill), 30);
            $merge(0, $firstMark - 1, $row);
        }
        for ($c = $firstMark; $c <= $lastMark; $c++) {
            $merge($c, $c, 7, 9);
        }

        // ---- Row 10: headings; row 11: thin gap like the sheet ----
        $head = fn (int $c, array $o = []) => $o + ['bold' => true, 'size' => 12, 'color' => self::NAVY, 'fill' => self::GREY_FILL, 'align' => 'center', 'b' => ['thick', $vRight($c), 'medium', $vLeft($c)]];
        $texts = [];
        foreach (self::LEAD as $c => $h) {
            $texts[$c] = [$h, $head($c)];
        }
        foreach ($slots as $k => $slot) {
            $c = $firstMark + $k;
            $texts[$c] = [$k % $perWeek === 0 ? "Week {$slot['week']}" : '', $head($c, ['align' => 'left'])];
        }
        $i = 0;
        foreach ($statuses as $s) {
            $texts[$totalsFrom + $i] = [$s['letter'], $head($totalsFrom + $i, ['color' => $this->statusColor($s['letter'])])];
            $i++;
        }
        $texts[$scoreCol] = [$maxScore, $head($scoreCol, ['format' => '0.00'])];
        $texts[$remarkCol] = ['', $head($remarkCol)];
        $add($line($texts, $head), 26);
        $add($line([], fn ($c) => ['b' => [null, $vRight($c), null, $vLeft($c)]]), 5);

        // ---- Students ----
        $first = $this->letter($firstMark);
        $last = $this->letter($lastMark);
        $cached = [];
        $markStyle = fn (int $c, ?string $status) => ['size' => 12, 'b' => ['grey', $vRight($c), 'grey', $vLeft($c)]] + match ($status) {
            'present' => ['color' => self::GREEN],
            'late' => ['color' => self::BLUE],
            'excused' => ['fill' => self::YELLOW_FILL],
            'unexcused' => ['color' => self::RED, 'fill' => self::RED_FILL],
            default => [],
        };
        $plain = fn (int $c, array $o = []) => $o + ['size' => 12, 'align' => 'center', 'b' => ['grey', $vRight($c), 'grey', $vLeft($c)]];
        $statusKeys = array_keys($statuses);

        $oldAbsences = OldCampusAttendance::absencesInto($class, $students->modelKeys());

        foreach ($students as $i => $s) {
            $r = $row + 1;
            $marks = $records[$s->id] ?? collect();
            $counts = $marks->countBy()->all();
            $texts = [
                0 => [$i + 1, $plain(0)],
                1 => [mb_strtoupper((string) ($s->name_en ?: $s->name_kh)), $plain(1, ['align' => 'left'])],
                2 => [mb_strtoupper(mb_substr((string) $s->gender, 0, 1)), $plain(2)],
                3 => [(string) $s->student_code, $plain(3)],
                4 => [$s->major?->code ?: (string) $s->major?->name_en, $plain(4)],
                5 => [$retakes[$s->id] ?? EGrade::degree($s->degreeType?->code), $plain(5)],
            ];
            foreach ($slots as $k => $slot) {
                $status = $slot['session'] ? ($marks["{$slot['session']->id}-{$slot['period']}"] ?? null) : null;
                $texts[$firstMark + $k] = [$status ? ($statuses[$status]['letter'] ?? '') : '', $markStyle($firstMark + $k, $status)];
            }
            // Totals as formulas, so marks changed in Excel recount. Each column carries its weight in the
            // score (the sheet's E column counts half: two E periods show 1). The score is out of the student's own
            // marks, so it starts on the day they joined the class: the same rule as AbsenceRules::score.
            $range = "{$first}{$r}:{$last}{$r}";
            $points = [];
            foreach ($statusKeys as $k => $key) {
                $c = $totalsFrom + $k;
                $ref = $this->letter($c).$r;
                $letter = $statuses[$key]['letter'];
                $weight = (float) ($weights[$key] ?? 0);
                // P, L and U show how many periods; E shows its weighted count, like the sheet.
                $isWeighted = $key === 'excused';
                $texts[$c] = [new FormulaCell('=COUNTIF('.$range.',"'.$letter.'")'.($isWeighted ? '*'.$weight : ''), null, null), $plain($c, ['color' => $this->statusColor($letter)])];
                $cached[$ref] = ($counts[$key] ?? 0) * ($isWeighted ? $weight : 1);
                if ($weight != 0) {
                    $points[] = $isWeighted ? $ref : "{$ref}*{$weight}";
                }
            }
            $scoreRef = $this->letter($scoreCol).$r;
            $held = '('.implode('+', array_map(fn ($x) => "COUNTIF({$range},\"{$x['letter']}\")", $statuses)).')';
            $lateRef = $this->letter($totalsFrom + (int) array_search('late', $statusKeys, true)).$r;
            $sum = implode('+', $points).'-INT('.$lateRef.'/'.config('attendance.score.late_group').')*'.config('attendance.score.late_group_penalty');
            $texts[$scoreCol] = [new FormulaCell("=IF({$held}=0,0,MAX(0,MIN(1,({$sum})/{$held}))*{$maxScore})", null, null), $plain($scoreCol, ['format' => '0.00'])];
            $cached[$scoreRef] = AbsenceRules::score($counts) ?? 0;
            $before = $oldAbsences[$s->id] ?? 0;
            $alert = AbsenceRules::alert(AbsenceRules::absences($counts) + $before);
            $remark = trim(implode(' · ', array_filter([$s->pivot->remark, $s->pivot->admin_note, $alert['en'] ?? null, $this->oldCampusText($before)])));
            $texts[$remarkCol] = [$remark, $plain($remarkCol, $this->alertStyle($alert, ['color' => self::RED, 'fill' => self::YELLOW_FILL]))];
            $add($line($texts, fn ($c) => $plain($c)), 27);
        }

        // ---- Totals of each day, the key, the signature box, and the banner ----
        $lastRow = max(self::FIRST_STUDENT_ROW, self::FIRST_STUDENT_ROW + $students->count() - 1);
        $foot = [
            ['P : Present', 'Total Present', 'P'],
            ['L : Late', 'Total Late', 'L'],
            ['U : Unexcuse Absent', 'Total Unexcuse Absent', 'U'],
            ['E : Excuse Absent', 'Total Excuse Absent', 'E'],
        ];
        foreach ($foot as $i => [$key, $label, $letter]) {
            $r = $row + 1;
            $color = $this->statusColor($letter);
            $bold = fn (string $align) => ['bold' => true, 'size' => 12, 'color' => $color, 'align' => $align];
            $texts = [
                0 => [$i === 0 ? 'Note:' : '', ['bold' => true, 'size' => 12]],
                1 => [$key, $bold('left')],
                4 => [$label, $bold('right') + ['b' => [null, 'thick', null, null]]],
            ];
            foreach ($slots as $k => $slot) {
                $c = $firstMark + $k;
                $col = $this->letter($c);
                $texts[$c] = [new FormulaCell("=COUNTIF({$col}".self::FIRST_STUDENT_ROW.":{$col}{$lastRow},\"{$letter}\")", null, null), $bold('center') + ['b' => ['grey', $vRight($c), 'grey', $vLeft($c)]]];
                $status = array_search($letter, array_column($statuses, 'letter'), true);
                $cached[$col.$r] = $slot['session'] ? $students->filter(fn ($s) => ($records[$s->id]["{$slot['session']->id}-{$slot['period']}"] ?? null) === $statusKeys[$status])->count() : 0;
            }
            $texts[$totalsFrom] = [match ($i) {
                0 => "Lecturer's Signature", 3 => 'Name: ______________________________', default => ''
            }, ['bold' => true, 'size' => 12, 'align' => 'center']];
            $add($line($texts, fn ($c) => ['b' => [null, $c === $lastCol || $c === $firstMark - 1 ? 'thick' : null, null, null]]), 24);
            $merge(1, 3, $row);
            $merge(4, $firstMark - 1, $row);
            $merge($totalsFrom, $lastCol, $row);
        }
        if ($changedDays = $this->changedDaysText($sessions)) {
            $add($line([0 => [$changedDays, ['bold' => true, 'size' => 12, 'color' => self::RED, 'fill' => self::KIND_FILL, 'wrap' => true]]], fn () => ['fill' => self::KIND_FILL]), 28);
            $merge(0, $lastCol, $row);
        }
        $banner = ['fill' => 'FFE699', 'bold' => true, 'size' => 12];
        foreach (['-  Adding names is not allowed.', '-  Students not listed, please contact Enrollment Office 0968000113'] as $i => $text) {
            $edge = ['b' => [$i === 0 ? 'thick' : null, null, $i === 1 ? 'thick' : null, null]];
            $add($line([
                0 => [$text, $banner + $edge],
                $firstMark => [$i === 0 ? 'WHERE QUALITY COMES FIRST!' : '', ['size' => 20, 'align' => 'center'] + $banner + $edge],
            ], fn ($c) => $banner + $edge), 24);
            $merge(0, $firstMark - 1, $row);
        }
        $merge($firstMark, $lastCol, $row - 1, $row);

        return fn (\ZipArchive $zip) => $this->patch($zip, $index + 1, "{$first}".self::FIRST_STUDENT_ROW.":{$last}{$lastRow}", $cached);
    }

    /** The upright headings of the totals columns, worded as on the sheet. */
    private function totalsHeadings(array $statuses): array
    {
        $words = ['present' => 'Present', 'late' => 'Lated', 'excused' => 'Excuse Absent', 'unexcused' => 'Unexcuse Absent'];
        $out = [];
        foreach ($statuses as $key => $s) {
            $out[] = [$words[$key] ?? $s['en'], $this->statusColor($s['letter']) ?? self::NAVY];
        }
        $out[] = ["Total\nScore", self::NAVY];

        return $out;
    }

    private function statusColor(string $letter): string
    {
        return match ($letter) {
            'P' => self::GREEN,
            'L' => self::BLUE,
            'U' => self::RED,
            default => self::NAVY,
        };
    }

    /**
     * Adds what the writer library cannot: the logo, the P / L / E / U drop-down and colour rules on the
     * mark cells, and the computed values of the formulas (so previews that do not calculate still show the
     * totals; Excel and Google Sheets recalculate on open anyway).
     *
     * @param  array<string, float|int>  $cached  cell reference => value of its formula
     */
    private function patch(\ZipArchive $zip, int $number, string $marks, array $cached): void
    {
        $sheetPath = "xl/worksheets/sheet{$number}.xml";
        $xml = (string) $zip->getFromName($sheetPath);

        $xml = $this->withFormulaValues($xml, $cached);

        // Colour rules (dxf 0-3 added to styles.xml below) and the drop-down, placed before <pageMargins> as
        // the file format orders them.
        $rule = fn (int $dxf, string $letter) => '<cfRule type="cellIs" dxfId="'.$dxf.'" priority="'.($dxf + 1).'" operator="equal"><formula>"'.$letter.'"</formula></cfRule>';
        $extra = '<conditionalFormatting sqref="'.$marks.'">'.$rule(0, 'P').$rule(1, 'L').$rule(2, 'E').$rule(3, 'U').'</conditionalFormatting>'
            .'<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Attendance" error="Type P, L, E or U." sqref="'.$marks.'"><formula1>"P,L,E,U"</formula1></dataValidation></dataValidations>';
        $xml = preg_replace('/<pageMargins\b/', $extra.'<pageMargins', $xml, 1);

        $xml = $this->withLogo($zip, $xml, array_slice(self::LEAD_WIDTHS, 0, 4), $number);
        $zip->addFromString($sheetPath, $xml);

        // The colour rules' formats: P green text, L blue text, E yellow fill, U red fill with red text.
        $font = fn (string $rgb) => '<font><color rgb="FF'.$rgb.'"/></font>';
        $fill = fn (string $rgb) => '<fill><patternFill patternType="solid"><bgColor rgb="FF'.$rgb.'"/></patternFill></fill>';
        $dxfs = '<dxfs count="4"><dxf>'.$font(self::GREEN).'</dxf><dxf>'.$font(self::BLUE).'</dxf><dxf>'.$font('000000').$fill(self::YELLOW_FILL).'</dxf><dxf>'.$font(self::RED).$fill(self::RED_FILL).'</dxf></dxfs>';
        $styles = (string) $zip->getFromName('xl/styles.xml');
        $styles = preg_replace('/<dxfs[^>]*\/>|<dxfs\b.*?<\/dxfs>/s', '', $styles);
        $zip->addFromString('xl/styles.xml', str_replace('</cellStyles>', '</cellStyles>'.$dxfs, $styles));

        $this->recalculateOnOpen($zip);
    }
}
