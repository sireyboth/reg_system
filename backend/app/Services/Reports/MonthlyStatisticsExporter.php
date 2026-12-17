<?php

namespace App\Services\Reports;

use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;

/**
 * Monthly Statistics as .xlsx for management: first sheet "By batch" with the Active & drop summary and
 * its comparison with the month before, then one sheet "All tables" with every table of the printed page.
 */
class MonthlyStatisticsExporter
{
    public function write(array $report, string $path): void
    {
        $writer = new Writer;
        $writer->openToFile($path);
        $bold = (new Style)->setFontBold();
        $title = (new Style)->setFontBold()->setFontSize(13);

        $campus = $report['campus']['label'] ?? 'All campuses';
        $heading = "Monthly students statistics — {$campus} — {$report['month_name']} ".substr($report['month'], 0, 4);

        $writer->getCurrentSheet()->setName('By batch');
        $writer->addRow(Row::fromValues([$heading], $title));
        $writer->addRow(Row::fromValues(["From {$report['from']} to {$report['to']}".($report['academic_year'] ? " · Academic year {$report['academic_year']}" : '')]));
        $writer->addRow(Row::fromValues([]));
        $this->table($writer, $report['tables']['movement'], $bold);
        $writer->addRow(Row::fromValues([]));
        $this->table($writer, $report['tables']['movement_compare'], $bold);
        if (! $report['previous_month']) {
            $writer->addRow(Row::fromValues(['No earlier month is saved: save last month on the Monthly Report page to fill the comparison.']));
        }

        $this->byMonthSheet($writer, $report['by_month'], $heading, $bold, $title);

        $writer->addNewSheetAndMakeItCurrent()->setName('All tables');
        $writer->addRow(Row::fromValues([$heading], $title));
        foreach ($report['tables'] as $key => $table) {
            if (in_array($key, ['movement', 'movement_compare'], true)) {
                continue;
            }
            $writer->addRow(Row::fromValues([]));
            $this->table($writer, $table, $bold);
        }

        $writer->close();
    }

    /** Every figure month by month, then the change and the % change from the month before. */
    private function byMonthSheet(Writer $writer, array $byMonth, string $heading, Style $bold, Style $title): void
    {
        $months = $byMonth['months'];
        $labels = array_map(fn ($m) => $m['label'].($m['live'] ? ' (live)' : ''), $months);

        $writer->addNewSheetAndMakeItCurrent()->setName('By month');
        $writer->addRow(Row::fromValues([$heading], $title));
        $writer->addRow(Row::fromValues(['Saved months as on the Monthly Report; the selected month counted live from the student list.']));
        $writer->addRow(Row::fromValues([]));

        $writer->addRow(Row::fromValues(['FIGURES', ...$labels], $bold));
        foreach ($byMonth['metrics'] as $m) {
            $writer->addRow(Row::fromValues([$m['label'], ...array_map(fn ($month) => $month['values'][$m['key']], $months)]));
        }

        foreach (['CHANGE FROM THE MONTH BEFORE' => false, '% CHANGE FROM THE MONTH BEFORE' => true] as $label => $percent) {
            $writer->addRow(Row::fromValues([]));
            $writer->addRow(Row::fromValues([$label, ...$labels], $bold));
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
                $writer->addRow(Row::fromValues($row));
            }
        }
    }

    /** One table: title, optional group header, column header, batch rows, total row(s). */
    private function table(Writer $writer, array $table, Style $bold): void
    {
        $hasYear = collect($table['rows'])->contains(fn ($r) => $r['year'] !== null);
        $lead = $hasYear ? ['Batch', 'Year'] : ['Batch'];

        $writer->addRow(Row::fromValues([mb_strtoupper($table['title'])], $bold));
        if (! empty($table['groups'])) {
            $cells = array_fill(0, count($lead), null);
            foreach ($table['groups'] as $g) {
                $cells = [...$cells, $g['label'], ...array_fill(0, $g['span'] - 1, null)];
            }
            $writer->addRow(Row::fromValues($cells, $bold));
        }
        $writer->addRow(Row::fromValues([...$lead, ...$table['columns']], $bold));
        foreach ($table['rows'] as $r) {
            $writer->addRow(Row::fromValues([$r['label'], ...($hasYear ? [$r['year']] : []), ...$r['values']]));
        }
        if ($table['total'] !== null) {
            $writer->addRow(Row::fromValues(['Total', ...($hasYear ? [null] : []), ...$table['total']], $bold));
        }
        foreach ($table['totals'] ?? [] as $t) {
            $writer->addRow(Row::fromValues(['Total', $t['year'], ...$t['values']], $bold));
        }
    }
}
