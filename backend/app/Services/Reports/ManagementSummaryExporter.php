<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/** The Monthly Summary Report as .xlsx: the same tables as the pages, one tab for each campus and for all campuses. */
class ManagementSummaryExporter
{
    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        foreach ($report['sheets'] as $i => $page) {
            $sheet = $i === 0 ? ExcelSheet::first($writer, $page['campus_label']) : ExcelSheet::next($writer, $page['campus_label']);
            $this->page($sheet, $report, $page);
        }

        $writer->close();
    }

    private function page(ExcelSheet $sheet, array $report, array $page): void
    {
        $sheet->title("Western University — Monthly Summary Report, {$report['month_label']} ({$page['campus_label']})")
            ->note($report['previous_label'] ? "Compared with {$report['previous_label']}" : 'No earlier month is saved, so movements are not known.');

        $sheet->blank()->header(['Figure', 'This month', 'Last month'], main: false);
        foreach ($page['headline'] as $figure) {
            $sheet->row([$figure['label'], $figure['current'], $figure['previous']]);
        }

        foreach (array_filter($page['tables']) as $table) {
            $sheet->blank()->section(mb_strtoupper($table['title']))->header($table['columns'], main: false);
            foreach ($table['rows'] as $row) {
                in_array($row['kind'], ['plain', 'percent'], true) ? $sheet->row($row['cells']) : $sheet->total($row['cells']);
            }
        }
        $sheet->finish();
    }
}
