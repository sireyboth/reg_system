<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/** The monthly Certificate Letters report as .xlsx: the same three tables as the page, on one sheet. */
class MonthlyLettersExporter
{
    private const COLUMNS = ['taken' => 'Documents', 'done' => 'Done', 'in_progress' => 'In progress', 'cancelled' => 'Cancelled', 'reissued' => 'Reissued'];

    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $sheet = ExcelSheet::first($writer, 'Certificate Letters')
            ->title("Certificate Letters — {$report['month_name']}")
            ->note('Campus: '.($report['campus']['label'] ?? 'All campuses'));
        if ($report['undated'] > 0) {
            $sheet->note("{$report['undated']} imported letters have no date and are not counted");
        }

        foreach (['by_type' => ['BY LETTER TYPE', 'Letter type'], 'by_campus' => ['BY CAMPUS', 'Campus']] as $key => [$title, $lead]) {
            $sheet->blank()->section($title)->header([$lead, ...array_values(self::COLUMNS)], main: false);
            foreach ($report[$key]['rows'] as $row) {
                $sheet->row([$row['label'], ...$this->values($row)]);
            }
            $sheet->total(['Total', ...$this->values($report[$key]['total'])]);
        }

        $sheet->blank()->section('BY MONTH')->header(['Month', 'Documents', 'Done', 'Cancelled'], main: false);
        foreach ($report['by_month'] as $month) {
            $sheet->row([$month['label'], $month['taken'], $month['done'], $month['cancelled']]);
        }
        $sheet->finish();

        $writer->close();
    }

    private function values(array $counts): array
    {
        return array_map(fn (string $key) => $counts[$key], array_keys(self::COLUMNS));
    }
}
