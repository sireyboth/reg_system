<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/** The Segmentation Report as .xlsx: the same two tables, one tab for each campus and for all campuses. */
class SegmentationReportExporter
{
    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        foreach ($report['sheets'] as $i => $page) {
            $sheet = $i === 0 ? ExcelSheet::first($writer, $page['campus_label']) : ExcelSheet::next($writer, $page['campus_label']);
            $sheet->title("Western University — Segmentation Report, {$report['batch_label']} ({$page['campus_label']})")
                ->note('Province and high school of every student registered in the chosen batches.');

            if ($page['batches'] !== []) {
                $sheet->blank()->section('BY BATCH')->header(['Batch', 'Total', 'Female'], main: false);
                foreach ($page['batches'] as $row) {
                    $sheet->row([$row['label'], $row['total'] ?: null, $row['female'] ?: null]);
                }
            }

            $sheet->blank()->section('BY PROVINCE / CITY')->header(['No', 'Province / City', 'Khmer', 'Total', 'Female'], main: false);
            foreach ($page['provinces'] as $n => $row) {
                $sheet->row([$n + 1, $row['label'], $row['label_kh'], $row['total'] ?: null, $row['female'] ?: null]);
            }
            $sheet->total(['', 'Total', '', $page['total'], $page['female']]);

            $sheet->blank()->section('HIGH SCHOOLS BY PROVINCE')->header(['No', 'Province / City', 'High school', 'Total', 'Female'], main: false);
            foreach ($page['school_groups'] as $group) {
                $sheet->total(['', $group['label'], '', $group['total'], $group['female'] ?: null]);
                foreach ($group['schools'] as $n => $row) {
                    $sheet->row([$n + 1, $group['label'], $row['label'], $row['total'] ?: null, $row['female'] ?: null]);
                }
            }
            $sheet->total(['', 'Total', '', $page['total'], $page['female']]);
            $sheet->finish();
        }

        $writer->close();
    }
}
