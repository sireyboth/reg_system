<?php

namespace App\Services\Awp;

use App\Models\Awp\AwpActivity;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Cell\FormulaCell;
use OpenSpout\Reader\XLSX\Reader;
use RuntimeException;

/**
 * Reads the unit tabs ("U1-...", "U2-...") of the registrar's work plan workbook. Columns: WBS, Activities,
 * Expense, Person, Priority, Status, Start, Duration, Due, Finalize, Concern note.
 */
class WorkPlanImporter
{
    /**
     * Adds the rows of a year that are not there yet. A WBS number already in the system is left alone, so
     * running it again never overwrites what a unit has changed.
     *
     * @return array{added: int, kept: int, skipped: list<string>}
     */
    public function import(string $path, int $year): array
    {
        $rows = $this->read($path);
        if ($rows === []) {
            throw new RuntimeException('No tabs with activities were found in this file.');
        }
        $result = ['added' => 0, 'kept' => 0, 'skipped' => []];
        DB::transaction(function () use ($rows, $year, &$result) {
            $existing = AwpActivity::query()->where('year', $year)->pluck('wbs')->flip()->all();
            $seen = [];
            foreach ($rows as $row) {
                if (isset($seen[$row['wbs']])) {
                    $result['skipped'][] = "{$row['wbs']} {$row['name']} (number used twice)";
                } elseif (isset($existing[$row['wbs']])) {
                    $result['kept']++;
                } else {
                    AwpActivity::query()->create(['year' => $year, ...array_diff_key($row, array_flip(['source_id', 'unreadable', 'blank_status']))]);
                    $result['added']++;
                }
                $seen[$row['wbs']] = true;
            }
        });

        return $result;
    }

    /** The tab of an exported file. Excel allows 31 characters. */
    public static function tabName(int $unit): string
    {
        return mb_substr(config("awp.units.{$unit}"), 0, 31);
    }

    /** The unit a tab belongs to: an exported tab by its name, the registrar's sheet by "U1-". */
    private function unitOfTab(string $name): ?int
    {
        foreach (array_keys(config('awp.units')) as $unit) {
            if (strcasecmp($name, self::tabName($unit)) === 0) {
                return $unit;
            }
        }
        $number = preg_match('/^U(\d)-/', $name, $m) ? (int) $m[1] : null;

        return isset(config('awp.units')[$number]) || isset(config('awp.merged_tabs')[$number]) ? $number : null;
    }

    /**
     * The activity rows of the unit tabs. `source_id` is the ID column of an export, `unreadable` names the
     * cells that hold something not understood (left empty in the row).
     */
    public function read(string $path): array
    {
        $labels = collect(config('awp.statuses'))->mapWithKeys(fn ($s, $key) => [mb_strtolower($s['label']) => $key])->all();
        $reader = new Reader;
        $reader->open($path);
        $rows = [];
        try {
            foreach ($reader->getSheetIterator() as $sheet) {
                $unit = $this->unitOfTab($sheet->getName());
                if ($unit === null) {
                    continue;
                }
                $exported = false;
                foreach ($sheet->getRowIterator() as $row) {
                    $cells = array_map(function ($cell) use ($exported) {
                        // The reader takes any text starting with "=" for a formula. In our own export there
                        // are no formulas, so one without a result is the text itself.
                        $value = $cell instanceof FormulaCell ? ($cell->getComputedValue() ?? ($exported ? $cell->getValue() : null)) : $cell->getValue();

                        return $value instanceof DateTimeInterface ? $value->format('Y-m-d') : trim((string) (is_scalar($value) ? $value : ''));
                    }, array_slice($row->getCells(), 0, 12));
                    [$wbs, $name, $expense, $person, $priority, $status, $start, $duration, , $finalized, $note, $id] = array_pad($cells, 12, '');
                    $exported = $exported || str_starts_with($id, 'ID (');
                    // Title, instructions, headings and the END line have no WBS number of this unit.
                    if (! preg_match("/^{$unit}(\.\d+)*$/", $wbs) || $name === '') {
                        continue;
                    }
                    $date = fn (string $v) => preg_match('/^(\d{4})-(\d{2})-(\d{2})$/', $v, $d) && checkdate((int) $d[2], (int) $d[3], (int) $d[1]) ? $v : null;
                    $priority = collect(config('awp.priorities'))->first(fn ($p) => strcasecmp($p, $priority) === 0, $priority);
                    $days = ctype_digit($duration) && (int) $duration <= 1500 ? (int) $duration : null;
                    $unreadable = array_keys(array_filter([
                        'priority' => $priority !== '' && ! in_array($priority, config('awp.priorities'), true),
                        'status' => $status !== '' && ! isset($labels[mb_strtolower($status)]),
                        'start date' => $start !== '' && $date($start) === null,
                        'days' => $duration !== '' && $days === null,
                        'finalize date' => $finalized !== '' && $date($finalized) === null,
                    ]));
                    $rows[] = [
                        'unit' => $unit, 'wbs' => $wbs,
                        // The sheet's title rows read "GRADING UNIT"; the registrar wants the name alone.
                        'name' => mb_substr($wbs === (string) $unit ? preg_replace('/\s+UNIT$/i', '', $name) : $name, 0, 500),
                        'expense' => $expense ?: null, 'person' => $person ?: null,
                        'priority' => in_array($priority, config('awp.priorities'), true) ? $priority : null,
                        'status' => $labels[mb_strtolower($status)] ?? 'not_started',
                        'start_date' => $date($start),
                        'duration_days' => $days,
                        'finalized_on' => $date($finalized), 'concern_note' => $note ?: null,
                        'source_id' => ctype_digit($id) ? (int) $id : null, 'unreadable' => $unreadable, 'blank_status' => $status === '',
                    ];
                }
            }
        } finally {
            $reader->close();
        }

        return $this->merge($rows);
    }

    /**
     * A merged tab joins its unit as further headings after the unit's own: 2.1 becomes 1.8, 2.1.3 becomes 1.8.3.
     * The tab's title row is left out; its name starts each moved heading instead.
     */
    public function merge(array $rows): array
    {
        foreach (config('awp.merged_tabs') as $from => $into) {
            $last = collect($rows)->filter(fn ($r) => preg_match("/^{$into}\.\d+$/", $r['wbs']))->map(fn ($r) => (int) explode('.', $r['wbs'])[1])->max() ?? 0;
            $numbers = [];
            $merged = [];
            foreach ($rows as $row) {
                if ($row['unit'] !== $from) {
                    $merged[] = $row;

                    continue;
                }
                $parts = explode('.', $row['wbs']);
                if (count($parts) < 2) {
                    continue;
                }
                $numbers[$parts[1]] ??= ++$last;
                if (count($parts) === 2 && ! str_starts_with(mb_strtolower($row['name']), 'transfer')) {
                    $row['name'] = 'Transfer: '.$row['name'];
                }
                $parts[0] = (string) $into;
                $parts[1] = (string) $numbers[$parts[1]];
                $merged[] = [...$row, 'unit' => $into, 'wbs' => implode('.', $parts)];
            }
            $rows = $merged;
        }

        return $rows;
    }
}
