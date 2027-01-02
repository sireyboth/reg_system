<?php

namespace App\Services\Attendance;

use App\Services\Exports\ExcelFormat;
use App\Models\AcademicYear;
use App\Models\Attendance\AttendanceClass;
use App\Services\Grading\GradingService;
use OpenSpout\Common\Entity\Cell\FormulaCell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\AutoFilter;
use OpenSpout\Writer\XLSX\Entity\SheetView;
use OpenSpout\Writer\XLSX\Options;
use OpenSpout\Writer\XLSX\Writer;

/**
 * One class's "OFFICIAL E-GRADE" sheet (a sheet of ClassWorkbook) in the registrar's layout. Homework, total, grade, grade point and
 * result are formulas, so scores typed in Excel recalculate with the same rules as the system (EGrade).
 *
 *   A Nº, B NAME, C SEX, D ID, E Major, F Degree, G Att., H-K Homework (3 scores + average), L Assignment,
 *   M Mid-Term, N Semester Exam, O Total, P Grade, Q Grade Point, R Result, S Lec. Remark
 */
class EGradeExporter
{
    use SheetParts;

    private const WIDTHS = [5.5, 28, 6.5, 10, 13, 14, 8, 6, 6, 6, 7, 8, 8, 8, 10, 8, 8, 10, 26];

    private const LAST = 18;

    private const FIRST_STUDENT_ROW = 9;

    public function __construct(private EGrade $grades, private GradingService $grading) {}

    /**
     * Writes the class on the writer's current sheet.
     *
     * @return \Closure(\ZipArchive): void what to add to the finished file (ClassWorkbook runs it)
     */
    public function addSheet(Writer $writer, Options $options, AttendanceClass $class): \Closure
    {
        $class->load('batch', 'major.faculty', 'classGroup', 'lecturer');
        $rows = $this->grades->rows($class);
        $students = $class->students()->with('major.faculty')->get(['students.id', 'major_id']);
        $max = $class->gradeMax();
        $year = $class->academic_year_id ? AcademicYear::query()->find($class->academic_year_id)?->name_en : null;

        $sheet = $writer->getCurrentSheet();
        $index = $sheet->getIndex();
        foreach (self::WIDTHS as $i => $w) {
            $sheet->setColumnWidth($w, $i + 1);
        }
        $sheet->setName('E-Grade');
        $sheet->setSheetView((new SheetView)->setFreezeRow(self::FIRST_STUDENT_ROW)->setFreezeColumn('C'));
        $sheet->setPrintTitleRows('$7:$8');
        $sheet->setAutoFilter(new AutoFilter(0, 8, self::LAST, max(self::FIRST_STUDENT_ROW, self::FIRST_STUDENT_ROW + count($rows) - 1)));

        $row = 0;
        // $texts[col] => [value, style]; the other columns get $fill.
        $add = function (array $texts, array $fill, float $height) use ($writer, &$row) {
            $cells = [];
            for ($c = 0; $c <= self::LAST; $c++) {
                [$value, $style] = $texts[$c] ?? ['', $fill];
                $cells[] = $value instanceof FormulaCell ? new FormulaCell($value->getValue(), $this->style($style), null) : ExcelFormat::valueCell($value, $this->style($style));
            }
            $writer->addRow((new Row($cells))->setHeight($height));
            $row++;
        };
        $merge = fn (int $c1, int $c2, int $r1, ?int $r2 = null) => $options->mergeCells($c1, $r1, $c2, $r2 ?? $r1, $index);

        // ---- Rows 1-4: logo, kingdom, title ----
        $add([14 => ['KINGDOM OF CAMBODIA', ['size' => 12, 'align' => 'center']]], [], 22);
        $merge(14, self::LAST, 1);
        $merge(0, 2, 1, 4);
        $add([14 => ['Nation Religion King', ['size' => 14, 'bold' => true, 'align' => 'center']]], [], 24);
        $merge(14, self::LAST, 2);
        $add([
            3 => ['OFFICIAL E-GRADE', ['size' => 26, 'bold' => true, 'color' => self::NAVY, 'align' => 'center']],
            14 => ['———❖———', ['size' => 8, 'align' => 'center', 'valign' => 'top']],
        ], [], 40);
        $merge(3, 13, 3);
        $merge(14, self::LAST, 3);
        $under = ['b' => [null, null, 'thick', null]];
        $add([
            3 => ['Batch: '.$this->batchText($class).", Year: {$class->year_level}, Semester: {$class->semester}", ['size' => 15, 'bold' => true, 'color' => self::NAVY, 'align' => 'center'] + $under],
            14 => ['Version '.config('attendance.sheet_version'), ['size' => 9, 'italic' => true, 'align' => 'right', 'valign' => 'bottom'] + $under],
        ], $under, 26);
        $merge(3, 13, 4);
        $merge(14, self::LAST, 4);

        // ---- Rows 5-6: the class ----
        $box = ['b' => ['thin', 'thin', 'thin', 'thin'], 'bold' => true, 'size' => 12];
        $add([
            0 => [$this->facultyText($class, $students), $box],
            5 => ['Lecturer: '.($class->lecturer?->name_en ?? ''), $box],
            11 => ['Room: '.($class->room ?? ''), $box + ['align' => 'center']],
            15 => ['Academic Year: '.$year, $box + ['align' => 'center']],
        ], $box, 28);
        $add([
            0 => ['Major: '.$this->majorText($class, $students), $box],
            5 => ['Subject: '.$class->subject, $box],
            11 => ['Time: '.$class->timeText(), $box + ['align' => 'center']],
        ], $box, 28);
        foreach ([5, 6] as $r) {
            $merge(0, 4, $r);
            $merge(5, 10, $r);
        }
        $merge(11, 14, 5);
        $merge(15, self::LAST, 5);
        $merge(11, self::LAST, 6);

        // ---- Rows 7-8: headings and the most each part gives ----
        $head = ['b' => ['thin', 'thin', 'thin', 'thin'], 'bold' => true, 'size' => 11, 'fill' => self::GREY_FILL, 'align' => 'center', 'wrap' => true];
        $up = $head + ['rotate' => 90];
        $add([
            0 => ['Nº', $head], 1 => ['NAME', $head], 2 => ['SEX', $head], 3 => ['ID', $head], 4 => ['Major', $head], 5 => ['Degree', $head], 6 => ['Att.', $head],
            7 => ["Homework / Test /\nQuiz", $head], 11 => ["Assignment/\nProject", $up], 12 => ['Mid-Term', $up], 13 => ["Semester\nExam", $up],
            14 => ["Total Score\n100%", $up], 15 => ['Grade', $head], 16 => ["Grade\nPoint", $head], 17 => ['Result', $head], 18 => ['Lec. Remark', $head],
        ], $head, 78);
        $merge(7, 10, 7);
        $limit = ['color' => self::BLUE] + $head;
        $add([
            6 => [$max['attendance'], $limit], 10 => [$max['homework'], $limit], 11 => [$max['assignment'], $limit], 12 => [$max['midterm'], $limit],
            13 => [$max['final'], $limit], 14 => [array_sum($max), $limit],
        ], $limit, 24);

        // ---- Students ----
        // Letter and point from the grade scale, highest first: IF(O9>=96,"A+",IF(O9>=90,"A",...)).
        $scale = $this->grading->scale();
        $lookup = function (string $ref, string $field) use ($scale) {
            $out = $field === 'letter' ? '""' : '0';
            foreach ($scale->reverse() as $g) {
                $value = $field === 'letter' ? '"'.$g->letter.'"' : (float) $g->grade_point;
                $out = 'IF('.$ref.'>='.(float) $g->min_score.','.$value.','.$out.')';
            }

            return $out;
        };
        $pass = config('students.grading.pass_score');
        $cached = [];
        $cell = ['b' => ['thin', 'thin', 'thin', 'thin'], 'size' => 12, 'align' => 'center'];
        $score = $cell + ['format' => '0.00'];
        $grey = $score + ['fill' => 'F2F2F2'];
        foreach ($rows as $i => $s) {
            $r = $row + 1;
            $number = fn (?float $v) => [$v ?? '', $score];
            $good = $s['passed'];
            $add([
                0 => [$i + 1, $cell],
                1 => [mb_strtoupper((string) ($s['name_en'] ?: $s['name_kh'])), ['align' => 'left'] + $cell],
                2 => [mb_strtoupper(mb_substr((string) $s['gender'], 0, 1)), $cell],
                3 => [(string) $s['student_code'], $cell], 4 => [(string) $s['major'], $cell], 5 => [$s['degree'], $cell],
                6 => [$s['attendance'] ?? '', $grey],
                7 => $number($s['homework_1']), 8 => $number($s['homework_2']), 9 => $number($s['homework_3']),
                10 => [new FormulaCell("=IF(COUNT(H{$r}:J{$r})=0,0,ROUND(AVERAGE(H{$r}:J{$r}),2))", null, null), $grey],
                11 => $number($s['assignment']), 12 => $number($s['midterm']), 13 => $number($s['final']),
                14 => [new FormulaCell("=ROUND(SUM(G{$r},K{$r}:N{$r}),2)", null, null), ['bold' => true] + $grey],
                15 => [new FormulaCell('='.$lookup("O{$r}", 'letter'), null, null), ['bold' => true, 'fill' => 'FFF2CC', 'color' => $good ? '000000' : self::RED] + $cell],
                16 => [new FormulaCell('='.$lookup("O{$r}", 'grade_point'), null, null), $score],
                17 => [new FormulaCell("=IF(O{$r}>={$pass},\"Pass\",\"Fail\")", null, null), ['italic' => true, 'color' => $good ? self::GREEN : self::RED, 'fill' => $good ? 'E2F0D9' : self::RED_FILL] + $cell],
                18 => [implode(' · ', array_filter([$s['remark'], $s['alert']['en'] ?? null, $this->oldCampusText($s['absences_before'])])), $this->alertStyle($s['alert']) + ['align' => 'left', 'wrap' => true] + $cell],
            ], $cell, 25);
            $cached += ["K{$r}" => $s['homework'] ?? 0, "O{$r}" => $s['total'], "P{$r}" => $s['letter'], "Q{$r}" => $s['grade_point'], "R{$r}" => $good ? 'Pass' : 'Fail'];
        }

        if ($changedDays = $this->changedDaysText($class->sessions()->orderBy('date')->get(['id', 'date', 'kind', 'kind_note']))) {
            $note = ['bold' => true, 'size' => 11, 'color' => self::RED, 'fill' => self::KIND_FILL, 'wrap' => true];
            $add([0 => [$changedDays, $note]], $note, 32);
            $merge(0, self::LAST, $row);
        }

        // ---- Signatures ----
        $bold = ['bold' => true, 'size' => 12, 'align' => 'center'];
        $add([11 => ['Phnom Penh, ____________________', $bold]], [], 26);
        $merge(11, self::LAST, $row);
        foreach ([['Received by', 'Approved by', 'Prepared by'], ['Registrar-Exam Affair', 'Dean / Associate Dean', 'Lecturer']] as $texts) {
            $add([0 => [$texts[0], $bold], 5 => [$texts[1], $bold], 13 => [$texts[2], $bold]], [], 20);
            $merge(0, 4, $row);
            $merge(5, 12, $row);
            $merge(13, self::LAST, $row);
        }

        return function (\ZipArchive $zip) use ($cached, $index) {
            $file = 'xl/worksheets/sheet'.($index + 1).'.xml';
            $xml = $this->withFormulaValues((string) $zip->getFromName($file), $cached);
            // The library has one page setup for the whole file (the attendance sheet's): this sheet prints upright.
            $xml = str_replace('orientation="landscape"', 'orientation="portrait"', $xml);
            $zip->addFromString($file, $this->withLogo($zip, $xml, array_slice(self::WIDTHS, 0, 3), $index + 1));
        };
    }
}
