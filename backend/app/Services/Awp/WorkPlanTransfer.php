<?php

namespace App\Services\Awp;

use App\Models\Awp\AwpActivity;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Cell\NumericCell;
use OpenSpout\Common\Entity\Cell\StringCell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;

/**
 * The work plan as an Excel file, out and back in. One tab per unit with the registrar sheet's columns, plus
 * "ID": it says which activity a row is, so a row changed in Excel updates that activity even if numbers moved.
 */
class WorkPlanTransfer
{
    private const HEADERS = ['WBS', 'Activities', 'Expense', 'Person', 'Priority', 'Status', 'Start (YYYY-MM-DD)', 'Days', 'Due', 'Finalize (YYYY-MM-DD)', 'Concern note', 'ID (do not change)'];

    /** What an import may change. The number (WBS) is the system's and is never taken from a file. */
    private const FIELDS = ['name', 'expense', 'person', 'priority', 'status', 'start_date', 'duration_days', 'finalized_on', 'concern_note'];

    public function __construct(private WorkPlanImporter $importer) {}

    /** @param list<int> $units Returns the path of a temporary file. */
    public function export(int $year, array $units): string
    {
        $path = tempnam(sys_get_temp_dir(), 'awp').'.xlsx';
        $all = AwpActivity::query()->where('year', $year)->whereIn('unit', $units)->get()->sort(fn ($a, $b) => version_compare($a->wbs, $b->wbs));
        $writer = new Writer;
        $writer->openToFile($path);
        foreach (array_values($units) as $i => $unit) {
            $sheet = $i === 0 ? $writer->getCurrentSheet() : $writer->addNewSheetAndMakeItCurrent();
            $sheet->setName(WorkPlanImporter::tabName($unit));
            $sheet->setColumnWidth(60, 2);
            $sheet->setColumnWidth(18, 3, 4, 7, 10, 12);
            $writer->addRow(Row::fromValues(self::HEADERS, (new Style)->setFontBold()->setBackgroundColor('EDEDED')));
            foreach ($all->where('unit', $unit) as $a) {
                // Text cells on purpose: a name starting with "=" must never become a formula.
                $text = fn (?string $v) => new StringCell((string) $v, null);
                $writer->addRow(new Row([
                    $text($a->wbs), $text($a->name), $text($a->expense), $text($a->person), $text($a->priority),
                    $text($a->status ? config("awp.statuses.{$a->status}.label") : null), $text($a->start_date),
                    $a->duration_days === null ? $text(null) : new NumericCell($a->duration_days, null),
                    $text($a->due_date), $text($a->finalized_on), $text($a->concern_note), new NumericCell($a->id, null),
                ]));
            }
        }
        $writer->close();

        return $path;
    }

    /**
     * A row with a known ID updates that activity; a row whose number is not used yet is added; any other row
     * changes nothing. Only the units given are touched. With `$dryRun` the same report is made and nothing kept.
     *
     * @param  list<int>  $units
     * @return array{added: int, updated: int, unchanged: int, other_units: int, problems: list<string>}
     */
    public function import(string $path, int $year, array $units, bool $dryRun): array
    {
        $rows = $this->importer->read($path);
        $report = ['added' => 0, 'updated' => 0, 'unchanged' => 0, 'other_units' => 0, 'problems' => []];
        DB::beginTransaction();
        try {
            $existing = AwpActivity::query()->where('year', $year)->lockForUpdate()->get();
            $byId = $existing->keyBy('id');
            $numbers = $existing->pluck('wbs')->flip()->all();
            $done = [];
            foreach ($rows as $row) {
                if (! in_array($row['unit'], $units, true)) {
                    $report['other_units']++;

                    continue;
                }
                $label = "{$row['wbs']} {$row['name']}";
                $activity = $byId->get($row['source_id']);
                // A copied row keeps the ID of the row it came from: the second one is a new activity.
                if ($activity && ($activity->unit !== $row['unit'] || isset($done[$activity->id]))) {
                    $activity = null;
                }
                $data = array_intersect_key($row, array_flip(self::FIELDS));
                if ($activity) {
                    $done[$activity->id] = true;
                    if ($row['unreadable']) {
                        $report['problems'][] = "{$label}: not changed, cannot read ".implode(', ', $row['unreadable']).'.';

                        continue;
                    }
                    if (! $activity->isCounted()) {
                        $data = ['name' => $data['name']];
                    } elseif ($row['blank_status']) {
                        unset($data['status']);
                    }
                    $activity->fill($data);
                    if (! $activity->isDirty()) {
                        $report['unchanged']++;

                        continue;
                    }
                    // A different name in the file is no longer the account that was chosen.
                    if ($activity->isDirty('person')) {
                        $activity->person_user_id = null;
                    }
                    $activity->save();
                    $report['updated']++;
                } elseif (isset($numbers[$row['wbs']])) {
                    $report['problems'][] = "{$label}: not changed. Its number is already used and the row has no matching ID.";
                } else {
                    AwpActivity::query()->create(['year' => $year, 'unit' => $row['unit'], 'wbs' => $row['wbs'], ...$data]);
                    $numbers[$row['wbs']] = true;
                    $report['added']++;
                    if ($row['unreadable']) {
                        $report['problems'][] = "{$label}: added without ".implode(', ', $row['unreadable']).', which could not be read.';
                    }
                }
            }
            $dryRun ? DB::rollBack() : DB::commit();
        } catch (\Throwable $e) {
            DB::rollBack();

            throw $e;
        }

        return $report;
    }
}
