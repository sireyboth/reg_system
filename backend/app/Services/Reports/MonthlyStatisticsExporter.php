<?php

namespace App\Services\Reports;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use OpenSpout\Writer\XLSX\Writer;

/**
 * Monthly Statistics as .xlsx for management: first sheet "By batch" with the Active & drop summary and
 * its comparison with the month before, then one sheet "All tables" with every table of the printed page.
 */
class MonthlyStatisticsExporter
{
    public function write(array $report, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $campus = $report['campus']['label'] ?? 'All campuses';
        $heading = "Monthly students statistics — {$campus} — {$report['month_name']} ".substr($report['month'], 0, 4);

        $sheet = ExcelSheet::first($writer, 'By batch')
            ->title($heading)
            ->note("From {$report['from']} to {$report['to']}".($report['academic_year'] ? " · Academic year {$report['academic_year']}" : ''))
            ->blank();
        $this->table($sheet, $report['tables']['movement']);
        $sheet->blank();
        $this->table($sheet, $report['tables']['movement_compare']);
        if (! $report['previous_month']) {
            $sheet->note('No earlier month is saved: save last month on the Monthly Report page to fill the comparison.');
        }
        $sheet->finish();

        $this->byMonthSheet($writer, $report['by_month'], $heading);

        $sheet = ExcelSheet::next($writer, 'All tables')->title($heading);
        foreach ($report['tables'] as $key => $table) {
            if (in_array($key, ['movement', 'movement_compare'], true)) {
                continue;
            }
            $sheet->blank();
            $this->table($sheet, $table);
        }
        $sheet->finish();

        $writer->close();
    }

    /** Every figure month by month, then the change and the % change from the month before. */
    private function byMonthSheet(Writer $writer, array $byMonth, string $heading): void
    {
        $months = $byMonth['months'];
        $labels = array_map(fn ($m) => $m['label'].($m['live'] ? ' (live)' : ''), $months);

        $sheet = ExcelSheet::next($writer, 'By month')
            ->title($heading)
            ->note('Saved months as on the Monthly Report; the selected month counted live from the student list.')
            ->blank()
            ->header(['FIGURES', ...$labels], main: false);
        foreach ($byMonth['metrics'] as $m) {
            $sheet->row([$m['label'], ...array_map(fn ($month) => $month['values'][$m['key']], $months)]);
        }

        foreach (['CHANGE FROM THE MONTH BEFORE' => false, '% CHANGE FROM THE MONTH BEFORE' => true] as $label => $percent) {
            $sheet->blank()->header([$label, ...$labels], main: false);
            foreach ($byMonth['metrics'] as $m) {
                $row = [$m['label']];
                foreach ($months as $i => $month) {
                    if ($i === 0) {
                        $row[] = null;

                        continue;
                    }
                    $before = $months[$i - 1]['values'][$m['key']];
                    $now = $month['values'][$m['key']];
                    $row[] = $percent ? ($before > 0 ? round(($now - $before) / $before * 100, 1) : null) : $now - $before;
                }
                $sheet->row($row);
            }
        }
        $sheet->finish();
    }

    /** One table: title, optional group header, column header, batch rows, total row(s). */
    private function table(ExcelSheet $sheet, array $table): void
    {
        $hasYear = collect($table['rows'])->contains(fn ($r) => $r['year'] !== null);
        $lead = $hasYear ? ['Batch', 'Year'] : ['Batch'];

        $sheet->section(mb_strtoupper($table['title']));
        if (! empty($table['groups'])) {
            $cells = array_fill(0, count($lead), null);
            foreach ($table['groups'] as $g) {
                $cells = [...$cells, $g['label'], ...array_fill(0, $g['span'] - 1, null)];
            }
            $sheet->header($cells, main: false);
        }
        $sheet->header([...$lead, ...$table['columns']], main: false);
        foreach ($table['rows'] as $r) {
            $sheet->row([$r['label'], ...($hasYear ? [$r['year']] : []), ...$r['values']]);
        }
        if ($table['total'] !== null) {
            $sheet->total(['Total', ...($hasYear ? [null] : []), ...$table['total']]);
        }
        foreach ($table['totals'] ?? [] as $t) {
            $sheet->total(['Total', $t['year'], ...$t['values']]);
        }
    }
}
