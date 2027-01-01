<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/**
 * The Faculty Report as .xlsx, for a dean's planning: each major per campus by study year, new students by
 * batch, each batch semester by semester, and a SWOT page with the key figures and room to write.
 */
class FacultyReportExporter
{
    /**
     * @param  array<string, mixed>  $report  EnrollmentByYear::toArray()
     * @param  array<string, mixed>  $majorSheet  FacultyMajorSheet::toArray(), the first pages
     * @param  array<string, mixed>  $months  FacultyMonths::toArray()
     */
    public function write(array $report, array $majorSheet, array $months, string $scope, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $title = 'Western University — Faculty Report, '.now()->format('d M Y')." ({$scope})";
        $years = range(1, $report['year_levels']);
        $all = $report['sections'][0];
        $faculties = array_column($report['options']['faculty'], 'label', 'id');
        $faculty = fn (array $major) => $faculties[$major['faculty_id']] ?? '—';
        // The ids of the batches in the report, newest first.
        $batches = array_column($all['batches'], 'label', 'id');

        (new FacultyMajorExcel)->write($writer, $majorSheet, $title);

        $this->byMonth(ExcelSheet::next($writer, 'By month'), $title, $months, $report, $faculties);

        $sheet = ExcelSheet::next($writer, 'Major by year')->title($title)
            ->note('Active now = current semester is active. Dropped = current semester has a drop status. F = female.');
        foreach ($report['sections'] as $section) {
            $sheet->blank()->section(mb_strtoupper($section['label']));
            $sheet->header(['Faculty', 'Major', 'Campus', ...collect($years)->flatMap(fn ($y) => ["Year {$y}", "Year {$y} F"])->all(), 'Active', 'F', 'Dropped', 'Dropped F', 'Drop %'], main: false);
            foreach ($section['majors'] as $major) {
                foreach ($major['campuses'] as $campus) {
                    $sheet->row([$faculty($major), ...$this->yearRow($major['label'], $campus['label'], $campus)]);
                }
                $sheet->total([$faculty($major), ...$this->yearRow($major['label'], 'All campuses', $major)]);
            }
        }
        $sheet->finish();

        $sheet = ExcelSheet::next($writer, 'New students by batch')->title($title)
            ->note('Everyone registered in the batch, whatever happened since. F = female.');
        $sheet->blank()->header(['Faculty', 'Major', 'Campus', ...collect($batches)->flatMap(fn ($label) => [$label, "{$label} F"])->all()], main: false);
        $intake = fn (array $figures) => collect($batches)->keys()->flatMap(fn ($id) => ((array) $figures['intake'])[$id] ?? [0, 0])->all();
        foreach ($all['majors'] as $major) {
            foreach ($major['campuses'] as $campus) {
                $sheet->row([$faculty($major), $major['label'], $campus['label'], ...$intake($campus)]);
            }
            $sheet->total([$faculty($major), $major['label'], 'All campuses', ...$intake($major)]);
        }
        $sheet->finish();

        $sheet = ExcelSheet::next($writer, 'By semester')->title($title)->note('Each batch from its first semester.');
        $sheet->blank()->header(['Batch', 'Semester', 'Active', 'F', 'Dropped', 'Dropped F']);
        foreach ($all['batches'] as $batch) {
            foreach ($batch['terms'] as $i => $cell) {
                if ($cell !== null) {
                    $sheet->row([$batch['label'], $report['terms'][$i], ...$cell]);
                }
            }
        }
        $sheet->finish();

        $sheet = ExcelSheet::next($writer, 'SWOT')->title($title);
        $sheet->blank()->header(['Key figure', 'All', 'Female'], main: false);
        $sheet->row(['Active now', ...$all['now']['total']]);
        foreach ($years as $y) {
            $sheet->row(["Year {$y}", ...$all['now']['years'][$y - 1]]);
        }
        $sheet->row(['Dropped', ...collect([0, 1])->map(fn ($i) => array_sum(array_map(fn ($m) => $m['dropped'][$i], $all['majors'])))->all()]);
        foreach (['Strengths', 'Weaknesses', 'Opportunities', 'Threats', 'Marketing plan', 'Development plan'] as $heading) {
            $sheet->blank()->section(mb_strtoupper($heading))->blank()->blank()->blank();
        }
        $sheet->finish();

        $writer->close();
    }

    /** Each major's Active and Dropped in every saved month side by side, with the change since the month before. */
    private function byMonth(ExcelSheet $sheet, string $title, array $data, array $report, array $faculties): void
    {
        $months = array_slice($data['months'], -12);
        $sheet->title($title)->note('From the saved months, as on the Monthly Report. Change = the last month less the one before it.');
        $sheet->blank()->header([
            'Faculty', 'Major',
            ...array_map(fn ($m) => "Active {$m['label']}", $months), 'Active change',
            ...array_map(fn ($m) => "Dropped {$m['label']}", $months), 'Dropped change',
        ]);

        $majors = array_column($report['options']['major'], 'label', 'id');
        $cells = function (array $rows) use ($months) {
            $out = [];
            foreach (['studying', 'dropped'] as $figure) {
                $values = array_map(fn ($m) => array_sum(array_map(fn ($r) => $r['month'] === $m['month'] ? $r[$figure][0] : 0, $rows)), $months);
                $n = count($values);
                array_push($out, ...$values, ...[$n > 1 ? $values[$n - 1] - $values[$n - 2] : '']);
            }

            return $out;
        };

        $byMajor = collect($data['rows'])->groupBy(fn ($r) => (int) $r['major_id'])->sortBy(fn ($rows) => $faculties[$rows[0]['faculty_id']] ?? '');
        foreach ($byMajor as $id => $rows) {
            // Nobody active or dropped in any month: nothing to compare.
            if ($rows->sum(fn ($r) => $r['studying'][0] + $r['dropped'][0]) === 0) {
                continue;
            }
            $sheet->row([$faculties[$rows[0]['faculty_id']] ?? '—', $majors[$id] ?? 'No major', ...$cells($rows->all())]);
        }
        $sheet->total(['', 'TOTAL', ...$cells($data['rows'])]);
        $sheet->finish();
    }

    private function yearRow(string $major, string $campus, array $figures): array
    {
        $studying = $figures['total'][0];

        return [
            $major,
            $campus,
            ...collect($figures['years'])->flatten()->all(),
            ...$figures['total'],
            ...$figures['dropped'],
            // Drop % = dropped ÷ everyone who started (active + dropped), as on the registrar's sheet.
            $studying + $figures['dropped'][0] > 0 ? round($figures['dropped'][0] / ($studying + $figures['dropped'][0]) * 100, 2).'%' : '',
        ];
    }
}
