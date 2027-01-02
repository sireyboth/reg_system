<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelSheet;
use OpenSpout\Writer\XLSX\Writer;

/**
 * The registrar's "statistics by faculty and major" sheet as Excel pages: who is studying now, then one page
 * for all campuses together and one per campus, each batch by study year with Bachelor, Associate, total and
 * female columns for Active and Dropped, and a summary by shift under it. Same figures as the printed pages.
 */
class FacultyMajorExcel
{
    private array $data;

    /** Must be the workbook's first sheets. @param  array<string, mixed>  $data  FacultyMajorSheet::toArray() */
    public function write(Writer $writer, array $data, string $title): void
    {
        $this->data = $data;
        $this->currentStudents(ExcelSheet::first($writer, 'Current students'), $title);

        $this->campusPage(ExcelSheet::next($writer, 'All campuses by batch'), $title, null);
        if (count($data['campuses']) > 1) {
            foreach ($data['campuses'] as $campus) {
                $this->campusPage(ExcelSheet::next($writer, $campus['label']), $title, $campus);
            }
        }
    }

    private function currentStudents(ExcelSheet $sheet, string $title): void
    {
        $now = $this->data['now'];
        $years = $this->yearsIn(array_filter($now, fn ($r) => $r['kind'] === 'active'), 4);
        $campuses = count($this->data['campuses']) > 1 ? $this->data['campuses'] : [];

        $sheet->title($title)->note('Active = current semester, by the year the student is in. F = female. Unpaid students are counted as active.');
        $sheet->blank()->header([
            'No', 'Major', 'Code', ...array_map(fn ($y) => "Year {$y}", $years), 'Active total', 'F',
            ...array_column($campuses, 'label'), 'Dropped', 'Dropped F',
        ]);
        $this->majorRows($sheet, $now, function (?int $major) use ($now, $years, $campuses) {
            $mine = ['major_id' => $major];

            return [
                ...array_map(fn ($y) => $this->sum($now, $mine + ['kind' => 'active', 'year' => $y])[0], $years),
                ...$this->sum($now, $mine + ['kind' => 'active']),
                ...array_map(fn ($c) => $this->sum($now, $mine + ['kind' => 'active', 'campus_id' => $c['id']])[0], $campuses),
                ...$this->sum($now, $mine + ['kind' => 'drop']),
            ];
        });
        $sheet->finish();
    }

    private function campusPage(ExcelSheet $sheet, string $title, ?array $campus): void
    {
        $only = fn (array $rows) => $campus === null ? $rows : array_values(array_filter($rows, fn ($r) => $r['campus_id'] === $campus['id']));
        $history = $only($this->data['history']);
        $now = $only($this->data['now']);

        $sheet->title($title.' — '.($campus['label'] ?? 'All campuses'))
            ->note('Active in a year = active in its first semester. Dropped = moved out, deferred or dropped out in that year. F = female. Drop % = dropped ÷ everyone who started.');

        // Oldest batch first, as on the paper sheet. Batches before "detail_from_batch" are on the first page only.
        $from = (int) preg_replace('/\D/', '', $this->data['detail_from_batch']);
        foreach (array_reverse($this->data['batches']) as $batch) {
            $mine = array_values(array_filter($history, fn ($r) => $r['batch_id'] === $batch['id']));
            $number = (int) preg_replace('/\D/', '', $batch['label']);
            if ($mine === [] || ($number > 0 && $number < $from)) {
                continue;
            }
            $this->batch($sheet, $batch, $mine, array_values(array_filter($now, fn ($r) => $r['batch_id'] === $batch['id'])));
        }
        $sheet->finish();
    }

    private function batch(ExcelSheet $sheet, array $batch, array $history, array $now): void
    {
        $years = $this->yearsIn($history, 1);
        $degrees = $this->data['degrees'];
        // Column blocks: each degree, then the total and the female of the total.
        $blocks = [...array_map(fn ($d) => [$d['label'], ['degree_type_id' => $d['id']], 0], $degrees), ['Total', [], 0], ['Female', [], 1]];
        $kinds = [['Active', 'active'], ['Dropped', 'drop']];

        $sheet->blank()->section("BATCH {$batch['label']}");
        // Two heading rows: Active or Dropped over its degree blocks, then the year of each column.
        $group = ['', '', ''];
        $head = ['No', 'Major', 'Code'];
        foreach ($kinds as [$kind]) {
            foreach ($blocks as [$label]) {
                foreach ($years as $i => $y) {
                    $group[] = $i === 0 ? "{$kind} · {$label}" : '';
                    $head[] = "Y{$y}";
                }
            }
        }
        $sheet->header($group, main: false)->header($head, main: false);
        $this->majorRows($sheet, $history, function (?int $major) use ($history, $years, $blocks, $kinds) {
            $cells = [];
            foreach ($kinds as [, $kind]) {
                foreach ($blocks as [, $match, $at]) {
                    foreach ($years as $y) {
                        $cells[] = $this->sum($history, $match + ['major_id' => $major, 'kind' => $kind, 'year' => $y])[$at];
                    }
                }
            }

            return $cells;
        });

        $shifts = $this->data['shifts'];
        $sheet->blank()->header([
            '', "{$batch['label']} by year", 'Active', 'F', ...collect($shifts)->flatMap(fn ($s) => [$s['label'], 'F'])->all(), 'Unpaid now', 'Dropped', 'Dropped F', 'Drop %',
        ], main: false);
        foreach ($years as $y) {
            $dropped = $this->sum($history, ['kind' => 'drop', 'year' => $y]);
            $started = $this->sum($history, ['kind' => 'start', 'year' => $y])[0];
            $sheet->row([
                '', "Year {$y}", ...$this->sum($history, ['kind' => 'active', 'year' => $y]),
                ...collect($shifts)->flatMap(fn ($s) => $this->sum($history, ['kind' => 'active', 'year' => $y, 'shift_id' => $s['id']]))->all(),
                $this->sum($now, ['kind' => 'unpaid', 'year' => $y])[0], ...$dropped,
                $started > 0 ? round($dropped[0] / $started * 100, 2).'%' : '',
            ]);
        }
    }

    /** One row per major that has a figure, its faculty named above it, then the total row. */
    private function majorRows(ExcelSheet $sheet, array $rows, \Closure $cells): void
    {
        $used = array_flip(array_column($rows, 'major_id'));
        $majors = array_values(array_filter($this->data['majors'], fn ($m) => isset($used[$m['id']])));
        if (isset($used[0])) {
            $majors[] = ['id' => 0, 'label' => 'No major', 'code' => '', 'faculty_id' => null];
        }

        $faculties = array_column($this->data['faculties'], 'label', 'id');
        $faculty = false;
        foreach ($majors as $i => $major) {
            if ($major['faculty_id'] !== $faculty) {
                $faculty = $major['faculty_id'];
                $sheet->section($faculties[$faculty] ?? 'No faculty');
            }
            $sheet->row([$i + 1, $major['label'], $major['code'], ...$cells($major['id'])]);
        }
        $sheet->total(['', 'TOTAL', '', ...$cells(null)]);
    }

    /** [students, female] of the rows that match every key; a null major means all majors. */
    private function sum(array $rows, array $match): array
    {
        $total = [0, 0];
        if (array_key_exists('major_id', $match) && $match['major_id'] === null) {
            unset($match['major_id']);
        }
        foreach ($rows as $row) {
            foreach ($match as $key => $value) {
                if ($row[$key] !== $value) {
                    continue 2;
                }
            }
            $total[0] += $row['n'];
            $total[1] += $row['female'];
        }

        return $total;
    }

    /** Year 1 up to the latest year anyone reached, at least $atLeast of them. */
    private function yearsIn(array $rows, int $atLeast): array
    {
        return range(1, max([$atLeast, ...array_column($rows, 'year')]));
    }
}
