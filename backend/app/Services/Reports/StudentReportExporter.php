<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/** The Student Report as .xlsx: the same blocks as the printed page, one under the other on one sheet. */
class StudentReportExporter
{
    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $sheet = ExcelSheet::first($writer, 'Student Report')
            ->title("Western University — Student Report, {$report['month_label']} (".implode(', ', $report['campus_codes']).')')
            ->note($report['previous_label'] ? "Compared with {$report['previous_label']}" : 'No earlier month is saved, so there is nothing to compare with.');

        $previous = $report['previous_label'] ?? 'Last month';
        foreach ($report['sections'] as $section) {
            $groups = $section['groups'];
            $sheet->blank()->section(mb_strtoupper($section['title']));
            $sheet->header(['Category', ...collect($groups)->flatMap(fn ($g) => [$g['label'], null, null])->all()], main: false);
            $sheet->header([null, ...collect($groups)->flatMap(fn () => [$report['month_label'], $previous, 'Change'])->all()], main: false);

            foreach ($report['rows'] as $row) {
                $cells = [($row['kind'] === 'sub' ? '    ' : '').$row['label']];
                foreach ($groups as $g) {
                    $now = $g['current'][$row['key']];
                    $before = $g['previous'][$row['key']] ?? null;
                    array_push($cells, $now, $before, $now === null || $before === null ? null : $now - $before);
                }
                $row['kind'] === 'total' ? $sheet->total($cells) : $sheet->row($cells);
            }
        }

        $sheet->blank()->section('OPTIONAL (THIS MONTH)');
        $sheet->header(['Campus', ...$report['optional']['columns']], main: false);
        foreach ($report['optional']['rows'] as $row) {
            $sheet->row([$row['label'], ...$row['values']]);
        }
        $sheet->finish();

        $writer->close();
    }
}
