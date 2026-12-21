<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/**
 * The monthly report as .xlsx: one sheet with every campus together, one sheet per campus, and a sheet
 * comparing the two chosen months. Each month sheet lists the figures, then the change from the month before.
 */
class MonthlyReportExporter
{
    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $metrics = $report['metrics'];

        $sheet = ExcelSheet::first($writer, 'All campuses')->title('Monthly report — All campuses');
        $this->monthSheet($sheet, $metrics, collect($report['months'])->map(fn ($m) => [$m['label'], $m['values']])->all());

        foreach ($report['campuses'] as $campus) {
            $sheet = ExcelSheet::next($writer, $campus['label'])->title("Monthly report — {$campus['label']}");
            $months = collect($report['months'])->map(fn ($m) => [$m['label'], $campus['months'][$m['month']]])->all();
            $this->monthSheet($sheet, $metrics, $months);
        }

        $compare = $report['compare'];
        if ($compare && $compare['base']) {
            $sheet = ExcelSheet::next($writer, 'Compare')
                ->title("{$compare['base_label']} compared with {$compare['target_label']}")
                ->blank()
                ->section('All campuses')
                ->header(['Figure', $compare['base_label'], $compare['target_label'], 'Change', 'Change %'], main: false);
            foreach ($metrics as $m) {
                $a = $compare['base_values'][$m['key']];
                $b = $compare['target_values'][$m['key']];
                $sheet->row([$m['label'], $a, $b, $b - $a, $a > 0 ? round(($b - $a) / $a * 100, 1) : null]);
            }

            foreach ($compare['campuses'] as $campus) {
                $sheet->blank()->section($campus['label'])
                    ->header(['Figure', $compare['base_label'], $compare['target_label'], 'Change'], main: false);
                foreach ($metrics as $m) {
                    $a = $campus['base'][$m['key']];
                    $b = $campus['target'][$m['key']];
                    $sheet->row([$m['label'], $a, $b, $b - $a]);
                }
            }

            $mv = $compare['movement'];
            $sheet->blank()->section('Movement')->header(['Movement', 'Registrations'], main: false);
            foreach ([
                'New in the list (joined)' => $mv['joined'],
                'No longer in the list (left)' => $mv['left'],
                'In both months' => $mv['stayed'],
                'Changed campus' => $mv['changed_campus'],
            ] as $label => $value) {
                $sheet->row([$label, $value]);
            }
            $sheet->total(['Net change', $mv['net']])->finish();
        }

        $writer->close();
    }

    /** @param list<array{0: string, 1: array<string, int>}> $months label + values, oldest first */
    private function monthSheet(ExcelSheet $sheet, array $metrics, array $months): void
    {
        $labels = array_column($months, 0);
        $sheet->blank()->header(['Figure', ...$labels], main: false);
        foreach ($metrics as $m) {
            $sheet->row([$m['label'], ...array_map(fn ($month) => $month[1][$m['key']], $months)]);
        }

        $sheet->blank()->header(['Change from the month before', ...$labels], main: false);
        foreach ($metrics as $m) {
            $row = [$m['label']];
            foreach ($months as $i => $month) {
                $row[] = $i === 0 ? null : $month[1][$m['key']] - $months[$i - 1][1][$m['key']];
            }
            $sheet->row($row);
        }
        $sheet->finish();
    }
}
