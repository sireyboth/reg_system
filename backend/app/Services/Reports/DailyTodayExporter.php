<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/** One day's report as .xlsx: the counts by batch, faculty and major, then each student behind them. */
class DailyTodayExporter
{
    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $summary = ExcelSheet::first($writer, 'Summary');
        $summary->title("Western University — Daily Report, {$report['date']}")
            ->note('New, In and Out of the day and of the month up to that day. Studying = active now, Unpaid included.');
        foreach (['by_batch' => 'Batch', 'by_faculty' => 'Faculty', 'by_major' => 'Major'] as $key => $name) {
            $summary->blank()->section('BY '.mb_strtoupper($name))
                ->header([$name, 'New', 'In', 'Out', 'Month new', 'Month in', 'Month out', 'Studying'], main: false);
            foreach ($report[$key] as $line) {
                $summary->row([$line['label'], ...array_values($line['today']), ...array_values($line['month']), $line['studying']]);
            }
            $total = $report['total'];
            $summary->total(['Total', ...array_values($total['today']), ...array_values($total['month']), $total['studying']]);
        }
        $summary->finish();

        $list = ExcelSheet::next($writer, 'Students');
        $list->title("Students of {$report['date']}")
            ->header(['Student ID', 'Name', 'Type', 'Batch', 'Year', 'Shift', 'Faculty', 'Major', 'Campus']);
        foreach ($report['students'] as $s) {
            $list->row([$s['code'], $s['name'], $s['type'], $s['batch'], $s['year'], $s['shift'], $s['faculty'], $s['major'], $s['campus']]);
        }
        $list->finish();

        $writer->close();
    }
}
