<?php

namespace App\Services\Reports;

use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;

/**
 * The monthly report as .xlsx: one sheet with every campus together, one sheet per campus, and a sheet
 * comparing the two chosen months. Each month sheet lists the figures, then the change from the month before.
 */
class MonthlyReportExporter
{
    public function write(array $report, string $path): void
    {
        $writer = new Writer;
        $writer->openToFile($path);
        $bold = (new Style)->setFontBold();
        $metrics = $report['metrics'];

        $writer->getCurrentSheet()->setName('All campuses');
        $this->monthSheet($writer, $metrics, collect($report['months'])->map(fn ($m) => [$m['label'], $m['values']])->all(), $bold);

        foreach ($report['campuses'] as $campus) {
            $writer->addNewSheetAndMakeItCurrent()->setName(mb_substr(preg_replace('/[\\\\\/?*\[\]:]/', ' ', $campus['label']), 0, 31));
            $months = collect($report['months'])->map(fn ($m) => [$m['label'], $campus['months'][$m['month']]])->all();
            $this->monthSheet($writer, $metrics, $months, $bold);
        }

        $compare = $report['compare'];
        if ($compare && $compare['base']) {
            $writer->addNewSheetAndMakeItCurrent()->setName('Compare');
            $writer->addRow(Row::fromValues(["{$compare['base_label']} compared with {$compare['target_label']}"], $bold));
            $writer->addRow(Row::fromValues([]));
            $writer->addRow(Row::fromValues(['Figure', $compare['base_label'], $compare['target_label'], 'Change', 'Change %'], $bold));
            foreach ($metrics as $m) {
                $a = $compare['base_values'][$m['key']];
                $b = $compare['target_values'][$m['key']];
                $writer->addRow(Row::fromValues([$m['label'], $a, $b, $b - $a, $a > 0 ? round(($b - $a) / $a * 100, 1) : null]));
            }

            foreach ($compare['campuses'] as $campus) {
                $writer->addRow(Row::fromValues([]));
                $writer->addRow(Row::fromValues([$campus['label'], $compare['base_label'], $compare['target_label'], 'Change'], $bold));
                foreach ($metrics as $m) {
                    $a = $campus['base'][$m['key']];
                    $b = $campus['target'][$m['key']];
                    $writer->addRow(Row::fromValues([$m['label'], $a, $b, $b - $a]));
                }
            }

            $mv = $compare['movement'];
            $writer->addRow(Row::fromValues([]));
            $writer->addRow(Row::fromValues(['Movement', 'Registrations'], $bold));
            foreach ([
                'New in the list (joined)' => $mv['joined'],
                'No longer in the list (left)' => $mv['left'],
                'In both months' => $mv['stayed'],
                'Changed campus' => $mv['changed_campus'],
                'Net change' => $mv['net'],
            ] as $label => $value) {
                $writer->addRow(Row::fromValues([$label, $value]));
            }
        }

        $writer->close();
    }

    /** @param list<array{0: string, 1: array<string, int>}> $months label + values, oldest first */
    private function monthSheet(Writer $writer, array $metrics, array $months, Style $bold): void
    {
        $labels = array_column($months, 0);
        $writer->addRow(Row::fromValues(['Figure', ...$labels], $bold));
        foreach ($metrics as $m) {
            $writer->addRow(Row::fromValues([$m['label'], ...array_map(fn ($month) => $month[1][$m['key']], $months)]));
        }

        $writer->addRow(Row::fromValues([]));
        $writer->addRow(Row::fromValues(['Change from the month before', ...$labels], $bold));
        foreach ($metrics as $m) {
            $row = [$m['label']];
            foreach ($months as $i => $month) {
                $row[] = $i === 0 ? null : $month[1][$m['key']] - $months[$i - 1][1][$m['key']];
            }
            $writer->addRow(Row::fromValues($row));
        }
    }
}
