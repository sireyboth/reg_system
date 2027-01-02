<?php

namespace App\Services\Attendance;

use App\Services\Students\CellValue;
use Carbon\CarbonImmutable;
use OpenSpout\Common\Entity\Cell\FormulaCell;
use OpenSpout\Reader\XLSX\Reader;
use Throwable;

/**
 * Reads the "Att" sheet of a lecturer's own workbook (the registrar's Google Sheet, downloaded as .xlsx).
 * Only reads: what the values mean for the system is decided by LecturerSheetImporter.
 *
 * In the mark columns: first line lecturer, room, batch, year, semester; second line subject, shift, time. Below
 * them the term dates (left) with the class dates above each column, the headings, and a line per student.
 */
class LecturerSheet
{
    private const SHEET = 'Att';

    private const MAX_ROWS = 400;

    /**
     * @return ?array{lecturer: string, room: ?string, batch: string, year: string, semester: string, subject: string, shift: string,
     *     time: ?string, majors: ?string, academic_year: ?string, term: array{starts_on: string, ends_on: string, makeup_starts_on: ?string, makeup_ends_on: ?string},
     *     days: list<list<?string>>, students: list<array{code: ?string, name: ?string, marks: list<list<?string>>}>}
     *     null: not a filled-in attendance sheet. `days`: the dates above the two columns of each class day.
     */
    public function read(string $path): ?array
    {
        $rows = $this->rows($path);
        $header = $dates = $who = null;
        foreach (array_slice($rows, 0, 20, true) as $i => $row) {
            $cells = array_map(fn ($v) => (string) CellValue::text($v), $row);
            if ($who === null && preg_grep('/^Batch\s*\d+/i', $cells)) {
                $who = $i;
            }
            if ($dates === null && preg_grep('/^Term Starts/i', $cells)) {
                $dates = $i;
            }
            if (in_array('ID', $cells, true) && in_array('Week 1', $cells, true) && in_array('P', $cells, true)) {
                $header = $i;
                break;
            }
        }
        if ($header === null || $dates === null || $who === null) {
            return null;
        }
        $heading = array_map(fn ($v) => (string) CellValue::text($v), $rows[$header]);
        [$first, $end, $id, $name] = [array_search('Week 1', $heading, true), array_search('P', $heading, true), array_search('ID', $heading, true), array_search('Name', $heading, true)];

        $inMarks = fn (int $row) => array_values(array_filter(array_map(CellValue::text(...), array_slice($rows[$row] ?? [], $first, $end - $first)), fn ($v) => $v !== null));
        $line1 = $inMarks($who);
        $line2 = $inMarks($who + 1);
        $batchAt = array_key_first(preg_grep('/^Batch/i', $line1));
        $term = $this->term(array_slice($rows, $dates, $header - $dates));
        if ($batchAt === null || $batchAt < 1 || count($line2) < 2 || $term === null) {
            return null;
        }
        $above = implode(' ', array_map(fn ($r) => implode(' ', array_map(fn ($v) => (string) CellValue::text($v), $r)), array_slice($rows, 0, $who)));

        $days = [];
        for ($c = $first; $c < $end; $c += 2) {
            $days[] = [$this->date($rows[$dates][$c] ?? null), $this->date($rows[$dates][$c + 1] ?? null)];
        }
        $students = [];
        foreach (array_slice($rows, $header + 1) as $row) {
            // The key under the list: "Note:", "P : Present" ...
            if (preg_match('/^(Note|P\s*:)/i', (string) CellValue::text($row[0] ?? null)) || preg_match('/^P\s*:/i', (string) CellValue::text($row[$name] ?? null))) {
                break;
            }
            $marks = [];
            for ($c = $first; $c < $end; $c += 2) {
                $marks[] = [CellValue::text($row[$c] ?? null), CellValue::text($row[$c + 1] ?? null)];
            }
            $student = ['code' => CellValue::code($row[$id] ?? null), 'name' => CellValue::text($row[$name] ?? null), 'marks' => $marks];
            if ($student['code'] !== null || $student['name'] !== null) {
                $students[] = $student;
            }
        }

        return [
            'lecturer' => $line1[0], 'room' => $batchAt > 1 ? $line1[1] : null, 'batch' => $line1[$batchAt],
            'year' => $line1[$batchAt + 1] ?? '', 'semester' => $line1[$batchAt + 2] ?? '',
            'subject' => trim(preg_replace('/\s+/u', ' ', $line2[0])), 'shift' => $line2[1], 'time' => $line2[2] ?? null,
            'majors' => CellValue::text($rows[$who + 1][0] ?? null),
            'academic_year' => preg_match('/(\d{4})\s*-\s*(\d{4})/', $above, $m) ? "{$m[1]}-{$m[2]}" : null,
            'term' => $term, 'days' => $days, 'students' => $students,
        ];
    }

    /** @return list<list<mixed>> */
    private function rows(string $path): array
    {
        $reader = new Reader;
        $rows = [];
        try {
            $reader->open($path);
            foreach ($reader->getSheetIterator() as $sheet) {
                if ($sheet->getName() !== self::SHEET) {
                    continue;
                }
                foreach ($sheet->getRowIterator() as $row) {
                    // Names and dates are often formulas to the main list: their saved result is what counts.
                    $rows[] = array_map(fn ($cell) => $cell instanceof FormulaCell ? $cell->getComputedValue() : $cell->getValue(), $row->getCells());
                    if (count($rows) >= self::MAX_ROWS) {
                        break;
                    }
                }
                break;
            }
        } catch (Throwable) {
            return [];
        } finally {
            $reader->close();
        }

        return $rows;
    }

    /** Also a date with a wrong year (2926): LecturerSheetDays corrects it. */
    private function date(mixed $value): ?string
    {
        if ($value instanceof \DateTimeInterface) {
            return $value->format('Y-m-d');
        }
        if (is_numeric($value) && $value > 73050 && $value < 2000000) {
            return CarbonImmutable::create(1899, 12, 30)->addDays((int) $value)->format('Y-m-d');
        }

        return CellValue::date($value)?->format('Y-m-d');
    }

    /** "Term Starts: October 26, 2026", "Term Ends : ...", "Make up Class from ... to ...". */
    private function term(array $rows): ?array
    {
        $text = implode("\n", array_map(fn ($r) => implode("\n", array_map(fn ($v) => (string) CellValue::text($v), $r)), $rows));
        $date = '([A-Z][a-z]+ \d{1,2},? \d{4})';
        if (! preg_match("/Term Starts\s*:\s*{$date}/", $text, $start) || ! preg_match("/Term Ends\s*:\s*{$date}/", $text, $end)) {
            return null;
        }
        $makeup = preg_match("/Make up Class from\s*{$date},?\s*to\s*{$date}/", $text, $m) ? $m : null;
        $day = fn (?string $t) => $t === null ? null : CarbonImmutable::parse($t)->format('Y-m-d');

        return ['starts_on' => $day($start[1]), 'ends_on' => $day($end[1]), 'makeup_starts_on' => $day($makeup[1] ?? null), 'makeup_ends_on' => $day($makeup[2] ?? null)];
    }
}
