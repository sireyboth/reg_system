<?php

namespace App\Services\Attendance;

use App\Models\AcademicYear;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use Carbon\Carbon;
use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Border;
use OpenSpout\Common\Entity\Style\BorderPart;
use OpenSpout\Common\Entity\Style\CellAlignment;
use OpenSpout\Common\Entity\Style\CellVerticalAlignment;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\AutoFilter;
use OpenSpout\Writer\XLSX\Entity\SheetView;
use OpenSpout\Writer\XLSX\Options;
use OpenSpout\Writer\XLSX\Options\PageMargin;
use OpenSpout\Writer\XLSX\Options\PageOrientation;
use OpenSpout\Writer\XLSX\Options\PageSetup;
use OpenSpout\Writer\XLSX\Options\PaperSize;
use OpenSpout\Writer\XLSX\Writer;

/**
 * One class's "Students' Attendance Sheet" as .xlsx, in the registrar's own layout (Excel and Google Sheets):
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
 * Columns: each week has (class days a week x periods a meeting) columns, at least 15 weeks like the sheet.
 * Meetings fill them in order, so Week n is the n-th teaching week (a holiday week is skipped, not left blank).
 */
class AttendanceSheetExporter
{
    private const LEAD = ['Nº', 'Name', 'SEX', 'ID', 'Major', 'Degree'];

    /** Character widths of the lead columns (A-F), then of one mark column, the totals, score and remark. */
    private const LEAD_WIDTHS = [5.5, 28, 6.5, 9.5, 13, 12];

    private const MARK_WIDTH = 5.3;

    private const DAY_NAMES = [1 => 'Monday', 2 => 'Tuesday', 3 => 'Wednesday', 4 => 'Thursday', 5 => 'Friday', 6 => 'Saturday', 7 => 'Sunday'];

    private const HEADER_ROW = 10;

    private const FIRST_STUDENT_ROW = 12;

    // Colours of the registrar's sheet.
    private const NAVY = '1F3864';

    private const GREEN = '38A845';

    private const BLUE = '2F5597';

    private const RED = 'C00000';

    private const YELLOW_FILL = 'FFF2CC';

    private const RED_FILL = 'F4CCCC';

    private const GREY_FILL = 'EDEDED';

    private const LINE = 'BFBFBF';

    /** @var array<string, Style> */
    private array $styles = [];

    public function write(AttendanceClass $class, string $path): void
    {
        $class->load('campus', 'batch', 'shift', 'major.faculty', 'classGroup', 'lecturer');
        $statuses = (array) config('attendance.statuses');
        $weights = (array) config('attendance.score.weights');
        $maxScore = (float) config('attendance.score.max', 10);
        $periods = max(1, (int) $class->periods_per_meeting);
        $perWeek = max(1, count((array) $class->weekdays)) * $periods;

        // ---- Data ----
        $sessions = $class->sessions()->orderBy('date')->get(['id', 'date'])->values();
        $weeks = max(15, (int) ceil($sessions->count() * $periods / $perWeek));
        $markCount = $weeks * $perWeek;
        // Column slots in order: meeting i takes `periods` columns.
        $slots = array_map(fn ($i) => [
            'session' => $sessions[intdiv($i, $periods)] ?? null,
            'period' => $i % $periods + 1,
            'week' => intdiv($i, $perWeek) + 1,
        ], range(0, $markCount - 1));
        $periodsHeld = $sessions->count() * $periods;

        $records = AttendanceRecord::query()->whereIn('attendance_session_id', $sessions->pluck('id')->all() ?: [0])
            ->get(['attendance_session_id', 'student_id', 'period', 'status'])
            ->groupBy('student_id')
            ->map(fn ($r) => $r->mapWithKeys(fn ($x) => ["{$x->attendance_session_id}-{$x->period}" => $x->status]));
        $students = $class->students()->withTrashed()->with(['major.faculty', 'degreeType'])->orderBy('name_en')
            ->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'degree_type_id'])->values();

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

        $options = new Options;
        foreach (self::LEAD_WIDTHS as $i => $w) {
            $options->setColumnWidth($w, $i + 1);
        }
        $options->setColumnWidthForRange(self::MARK_WIDTH, $firstMark + 1, $lastMark + 1);
        $options->setColumnWidthForRange(6.3, $totalsFrom + 1, $scoreCol);
        $options->setColumnWidth(9, $scoreCol + 1);
        $options->setColumnWidth(30, $remarkCol + 1);
        $options->setPageSetup(new PageSetup(PageOrientation::LANDSCAPE, PaperSize::A4, 0, 1));
        $options->setPageMargin(new PageMargin(0.4, 0.3, 0.4, 0.3, 0.2, 0.2));

        $writer = new Writer($options);
        $writer->openToFile($path);
        $sheet = $writer->getCurrentSheet();
        $sheet->setName('Attendance');
        $sheet->setSheetView((new SheetView)->setFreezeRow(self::FIRST_STUDENT_ROW)->setFreezeColumn($this->letter($firstMark))->setZoomScale(90));
        $sheet->setPrintTitleRows('$'.self::HEADER_ROW.':$'.self::HEADER_ROW);
        $sheet->setAutoFilter(new AutoFilter(0, self::HEADER_ROW, $lastCol, self::FIRST_STUDENT_ROW + max(0, $students->count() - 1)));

        $row = 0;
        $add = function (array $cells, float $height) use ($writer, &$row) {
            $writer->addRow((new Row($cells))->setHeight($height));
            $row++;
        };
        $merge = fn (int $c1, int $c2, int $r1, ?int $r2 = null) => $c2 > $c1 || ($r2 ?? $r1) > $r1 ? $options->mergeCells($c1, $r1, $c2, $r2 ?? $r1) : null;
        // A full row: $texts[col] => [value, style options]; every other column gets $fill (for borders).
        $line = function (array $texts, callable $fill) use ($lastCol) {
            $cells = [];
            for ($c = 0; $c <= $lastCol; $c++) {
                [$value, $o] = $texts[$c] ?? ['', $fill($c)];
                $cells[] = Cell::fromValue($value, $this->style($o));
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
            $roomEnd + 1 => ['Time: '.implode(', ', array_map(fn ($d) => self::DAY_NAMES[$d] ?? $d, (array) $class->weekdays)), $info('center') + $box($roomEnd + 1, true)],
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
                $texts[$firstMark + $k] = [$date, $dateStyle($firstMark + $k, $last)];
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
        $heldRef = "COUNT(\${$first}\$7:\${$last}\$7)";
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
                5 => [$this->degreeText($s->degreeType?->code), $plain(5)],
            ];
            foreach ($slots as $k => $slot) {
                $status = $slot['session'] ? ($marks["{$slot['session']->id}-{$slot['period']}"] ?? null) : null;
                $texts[$firstMark + $k] = [$status ? ($statuses[$status]['letter'] ?? '') : '', $markStyle($firstMark + $k, $status)];
            }
            // Totals as formulas, so marks changed in Excel recount. Each column carries its weight in the
            // score (the sheet's E column counts half: two E periods show 1); the score is out of every period held.
            $range = "{$first}{$r}:{$last}{$r}";
            $points = [];
            foreach ($statusKeys as $k => $key) {
                $c = $totalsFrom + $k;
                $ref = $this->letter($c).$r;
                $letter = $statuses[$key]['letter'];
                $weight = (float) ($weights[$key] ?? 0);
                // P, L and U show how many periods; E shows its weighted count, like the sheet.
                $isWeighted = $key === 'excused';
                $texts[$c] = ['=COUNTIF('.$range.',"'.$letter.'")'.($isWeighted ? '*'.$weight : ''), $plain($c, ['color' => $this->statusColor($letter)])];
                $cached[$ref] = ($counts[$key] ?? 0) * ($isWeighted ? $weight : 1);
                if ($weight > 0) {
                    $points[] = $isWeighted ? $ref : ($weight == 1 ? $ref : "{$ref}*{$weight}");
                }
            }
            $scoreRef = $this->letter($scoreCol).$r;
            $texts[$scoreCol] = ['=IF('.$heldRef.'=0,0,('.(implode('+', $points) ?: '0').')/'.$heldRef.'*'.$maxScore.')', $plain($scoreCol, ['format' => '0.00'])];
            $cached[$scoreRef] = AbsenceRules::score($counts, $periodsHeld);
            $alert = AbsenceRules::alert(AbsenceRules::absences($counts));
            $remark = trim(implode(' · ', array_filter([$s->pivot->remark, $alert['en'] ?? null])));
            $texts[$remarkCol] = [$remark, $plain($remarkCol, ['color' => self::RED, 'fill' => self::YELLOW_FILL])];
            $add($line($texts, fn ($c) => $plain($c)), 27);
        }

        $writer->close();

        $lastRow = max(self::FIRST_STUDENT_ROW, self::FIRST_STUDENT_ROW + $students->count() - 1);
        $this->patch($path, "{$first}".self::FIRST_STUDENT_ROW.":{$last}{$lastRow}", $cached, $firstMark);
    }

    /**
     * "Faculty of Social Science", whether or not the stored name already starts with "Faculty of". A shared
     * subject (no class major) takes the faculty of the students' majors.
     */
    private function facultyText(AttendanceClass $class, $students): string
    {
        $name = $class->major?->faculty?->name_en
            ?? $students->map(fn ($s) => $s->major?->faculty?->name_en)->filter()->countBy()->sortDesc()->keys()->first();

        return $name ? 'Faculty of '.preg_replace('/^Faculty of\s+/i', '', $name) : 'Faculty of';
    }

    /** "TESOL+COMM": the class major, or every major on the list for a shared subject. */
    private function majorText(AttendanceClass $class, $students): string
    {
        if ($class->major) {
            return ($class->major->code ?: $class->major->name_en).($class->classGroup ? ' ('.($class->classGroup->code ?: $class->classGroup->name_en).')' : '');
        }

        return $students->map(fn ($s) => $s->major?->code ?: $s->major?->name_en)->filter()->unique()->sort()->implode('+');
    }

    /** "Batch 24" from a batch coded "B24" (or named "Batch 24"). */
    private function batchText(AttendanceClass $class): string
    {
        $value = (string) ($class->batch?->code ?: $class->batch?->name_en);

        return preg_match('/(\d+)/', $value, $m) ? 'Batch '.$m[1] : $value;
    }

    /** BA / AA like the sheet, from the degree type code (config attendance.degree_short). */
    private function degreeText(?string $code): string
    {
        return $code ? (string) (config('attendance.degree_short')[strtoupper($code)] ?? $code) : '';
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
     * Style from options: size, bold, italic, color, fill, align, valign, rotate, wrap, format and
     * b = [top, right, bottom, left] borders ('thin' / 'medium' / 'thick' black, 'grey' thin grey).
     */
    private function style(array $o): Style
    {
        $key = json_encode($o);
        if (isset($this->styles[$key])) {
            return $this->styles[$key];
        }
        $style = (new Style)->setFontName('Cambria')->setFontSize($o['size'] ?? 11)->setFontColor($o['color'] ?? '000000')
            ->setCellVerticalAlignment(match ($o['valign'] ?? 'center') {
                'top' => CellVerticalAlignment::TOP,
                'bottom' => CellVerticalAlignment::BOTTOM,
                default => CellVerticalAlignment::CENTER,
            });
        if (! empty($o['bold'])) {
            $style->setFontBold();
        }
        if (! empty($o['italic'])) {
            $style->setFontItalic();
        }
        if (isset($o['fill'])) {
            $style->setBackgroundColor($o['fill']);
        }
        if (isset($o['align'])) {
            $style->setCellAlignment(match ($o['align']) {
                'center' => CellAlignment::CENTER,
                'right' => CellAlignment::RIGHT,
                default => CellAlignment::LEFT,
            });
        }
        if (isset($o['rotate'])) {
            $style->setTextRotation($o['rotate']);
        }
        if (! empty($o['wrap'])) {
            $style->setShouldWrapText();
        }
        if (isset($o['format'])) {
            $style->setFormat($o['format']);
        }
        $parts = [];
        foreach (array_combine([Border::TOP, Border::RIGHT, Border::BOTTOM, Border::LEFT], $o['b'] ?? [null, null, null, null]) as $side => $kind) {
            if ($kind) {
                $parts[] = new BorderPart($side, $kind === 'grey' ? self::LINE : '000000', match ($kind) {
                    'thick' => Border::WIDTH_THICK,
                    'medium' => Border::WIDTH_MEDIUM,
                    default => Border::WIDTH_THIN,
                }, Border::STYLE_SOLID);
            }
        }
        if ($parts) {
            $style->setBorder(new Border(...$parts));
        }

        return $this->styles[$key] = $style;
    }

    /** 0-based column index to letters: 0 = A, 26 = AA. */
    private function letter(int $index): string
    {
        $letters = '';
        for ($n = $index + 1; $n > 0; $n = intdiv($n - 1, 26)) {
            $letters = chr(65 + ($n - 1) % 26).$letters;
        }

        return $letters;
    }

    /**
     * Adds what the writer library cannot: the logo, the P / L / E / U drop-down and colour rules on the
     * mark cells, and the computed values of the formulas (so previews that do not calculate still show the
     * totals; Excel and Google Sheets recalculate on open anyway).
     *
     * @param  array<string, float|int>  $cached  cell reference => value of its formula
     */
    private function patch(string $path, string $marks, array $cached, int $firstMark): void
    {
        $zip = new \ZipArchive;
        if ($zip->open($path) !== true) {
            throw new \RuntimeException('Could not finish the attendance sheet.');
        }
        $sheetPath = 'xl/worksheets/sheet1.xml';
        $xml = (string) $zip->getFromName($sheetPath);

        // Formula values.
        $xml = preg_replace_callback('/<c r="([A-Z]+\d+)"([^>]*)><f>(.*?)<\/f><\/c>/', function ($m) use ($cached) {
            return isset($cached[$m[1]]) ? '<c r="'.$m[1].'"'.$m[2].'><f>'.$m[3].'</f><v>'.$cached[$m[1]].'</v></c>' : $m[0];
        }, $xml);

        // Colour rules (dxf 0-3 added to styles.xml below) and the drop-down, placed before <pageMargins> as
        // the file format orders them.
        $rule = fn (int $dxf, string $letter) => '<cfRule type="cellIs" dxfId="'.$dxf.'" priority="'.($dxf + 1).'" operator="equal"><formula>"'.$letter.'"</formula></cfRule>';
        $extra = '<conditionalFormatting sqref="'.$marks.'">'.$rule(0, 'P').$rule(1, 'L').$rule(2, 'E').$rule(3, 'U').'</conditionalFormatting>'
            .'<dataValidations count="1"><dataValidation type="list" allowBlank="1" showErrorMessage="1" errorTitle="Attendance" error="Type P, L, E or U." sqref="'.$marks.'"><formula1>"P,L,E,U"</formula1></dataValidation></dataValidations>';
        $xml = preg_replace('/<pageMargins\b/', $extra.'<pageMargins', $xml, 1);

        // Logo in the top-left box (columns A-D, rows 1-4), centred. Column width in pixels ≈ characters × 7 + 5;
        // 1 px = 9525 EMU. The logo is 240 x 337 px, drawn 118 px tall.
        $logo = resource_path('exports/logo_wu.png');
        if (is_file($logo)) {
            $heightPx = 118;
            $widthPx = (int) round($heightPx * 240 / 337);
            $colPx = array_map(fn ($w) => (int) ($w * 7 + 5), array_slice(self::LEAD_WIDTHS, 0, 4));
            $left = max(0, intdiv(array_sum($colPx) - $widthPx, 2));
            $col = 0;
            while ($col < 3 && $left >= $colPx[$col]) {
                $left -= $colPx[$col++];
            }
            $zip->addFile($logo, 'xl/media/logo_wu.png');
            $zip->addFromString('xl/drawings/drawing1.xml',
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                .'<xdr:oneCellAnchor><xdr:from><xdr:col>'.$col.'</xdr:col><xdr:colOff>'.($left * 9525).'</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:from>'
                .'<xdr:ext cx="'.($widthPx * 9525).'" cy="'.($heightPx * 9525).'"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
                .'<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
                .'<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'.($widthPx * 9525).'" cy="'.($heightPx * 9525).'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>');
            $zip->addFromString('xl/drawings/_rels/drawing1.xml.rels',
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo_wu.png"/></Relationships>');

            $relName = 'xl/worksheets/_rels/sheet1.xml.rels';
            $drawingRel = '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing1.xml"/>';
            $rels = $zip->getFromName($relName);
            $zip->addFromString($relName, $rels
                ? str_replace('</Relationships>', $drawingRel.'</Relationships>', $rels)
                : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'.$drawingRel.'</Relationships>');
            if (! str_contains($xml, 'xmlns:r=')) {
                $xml = preg_replace('/<worksheet\b/', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', $xml, 1);
            }
            $xml = preg_match('/<legacyDrawing\b/', $xml)
                ? preg_replace('/<legacyDrawing\b/', '<drawing r:id="rIdLogo"/><legacyDrawing', $xml, 1)
                : str_replace('</worksheet>', '<drawing r:id="rIdLogo"/></worksheet>', $xml);

            $types = (string) $zip->getFromName('[Content_Types].xml');
            $png = str_contains($types, 'Extension="png"') ? '' : '<Default Extension="png" ContentType="image/png"/>';
            $zip->addFromString('[Content_Types].xml', str_replace('</Types>', $png.'<Override PartName="/xl/drawings/drawing1.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>', $types));
        }
        $zip->addFromString($sheetPath, $xml);

        // The colour rules' formats: P green text, L blue text, E yellow fill, U red fill with red text.
        $font = fn (string $rgb) => '<font><color rgb="FF'.$rgb.'"/></font>';
        $fill = fn (string $rgb) => '<fill><patternFill patternType="solid"><bgColor rgb="FF'.$rgb.'"/></patternFill></fill>';
        $dxfs = '<dxfs count="4"><dxf>'.$font(self::GREEN).'</dxf><dxf>'.$font(self::BLUE).'</dxf><dxf>'.$font('000000').$fill(self::YELLOW_FILL).'</dxf><dxf>'.$font(self::RED).$fill(self::RED_FILL).'</dxf></dxfs>';
        $styles = (string) $zip->getFromName('xl/styles.xml');
        $styles = preg_replace('/<dxfs[^>]*\/>|<dxfs\b.*?<\/dxfs>/s', '', $styles);
        $zip->addFromString('xl/styles.xml', str_replace('</cellStyles>', '</cellStyles>'.$dxfs, $styles));

        // Recalculate on open, so the totals follow any mark typed in.
        $workbook = (string) $zip->getFromName('xl/workbook.xml');
        if (! str_contains($workbook, '<calcPr')) {
            $zip->addFromString('xl/workbook.xml', str_replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>', $workbook));
        }
        $zip->close();
    }
}
