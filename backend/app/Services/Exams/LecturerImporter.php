<?php

namespace App\Services\Exams;

use App\Models\Exam\Lecturer;
use App\Services\Students\CellValue;
use Illuminate\Support\Facades\DB;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * Reads a lecturer list (first sheet): ID, English name, Khmer name, Phone. Headers are matched
 * by name in English or Khmer, in any order. Rows with an ID that already exists update that lecturer.
 */
class LecturerImporter
{
    /** Accepted header (lower case) => field. */
    private const HEADERS = [
        'id' => 'code', 'lecturer id' => 'code', 'code' => 'code', 'អត្តលេខ' => 'code', 'អត្តលេខសាស្ត្រាចារ្យ' => 'code',
        'name' => 'name_en', 'english name' => 'name_en', 'name (english)' => 'name_en', 'name en' => 'name_en', 'lecturer' => 'name_en',
        'khmer name' => 'name_kh', 'name (khmer)' => 'name_kh', 'name kh' => 'name_kh', 'ឈ្មោះ' => 'name_kh', 'នាមសាស្ត្រាចារ្យ' => 'name_kh', 'ឈ្មោះសាស្ត្រាចារ្យ' => 'name_kh',
        'phone' => 'phone', 'phone number' => 'phone', 'tel' => 'phone', 'លេខទូរស័ព្ទ' => 'phone',
    ];

    /**
     * @return array{dry_run: bool, fatal: ?string, total_rows: int, created: int, updated: int, skipped: int, problems: list<array{row: int, message: string}>}
     */
    public function import(string $path, string $extension, bool $dryRun = false): array
    {
        $report = ['dry_run' => $dryRun, 'fatal' => null, 'total_rows' => 0, 'created' => 0, 'updated' => 0, 'skipped' => 0, 'problems' => []];

        try {
            $rows = $this->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }

        $headerIndex = null;
        $map = [];
        foreach ($rows as $i => $row) {
            $map = $this->mapHeaders($row);
            if (in_array('code', $map, true) && (in_array('name_en', $map, true) || in_array('name_kh', $map, true))) {
                $headerIndex = $i;
                break;
            }
        }
        if ($headerIndex === null) {
            return ['fatal' => 'No header row found. The file needs at least the columns "ID" and "Name" (or "Khmer Name").'] + $report;
        }

        $seen = [];
        $apply = function () use ($rows, $headerIndex, $map, &$report, &$seen) {
            foreach (array_slice($rows, $headerIndex + 1, null, true) as $i => $row) {
                $values = [];
                foreach ($map as $col => $field) {
                    $values[$field] = $field === 'phone' ? $this->phone($row[$col] ?? null) : CellValue::text($row[$col] ?? null);
                }
                if (array_filter($values) === []) {
                    continue;
                }

                $report['total_rows']++;
                $line = $i + 1;
                $code = $values['code'] ?? null;
                $name = $values['name_en'] ?? $values['name_kh'] ?? null;

                if (! $code) {
                    $report['skipped']++;
                    $report['problems'][] = ['row' => $line, 'message' => 'Lecturer ID is empty.'];

                    continue;
                }
                if (! $name) {
                    $report['skipped']++;
                    $report['problems'][] = ['row' => $line, 'message' => "Lecturer {$code} has no name."];

                    continue;
                }
                if (isset($seen[$code])) {
                    $report['skipped']++;
                    $report['problems'][] = ['row' => $line, 'message' => "Lecturer ID {$code} is already on row {$seen[$code]}."];

                    continue;
                }
                $seen[$code] = $line;

                $attributes = array_filter([
                    'name_en' => $values['name_en'] ?? $values['name_kh'],
                    'name_kh' => $values['name_kh'] ?? null,
                    'phone' => $values['phone'] ?? null,
                ], fn ($v) => $v !== null);

                $existing = Lecturer::where('code', $code)->first();
                if ($existing) {
                    $existing->update($attributes);
                    $report['updated']++;
                } else {
                    Lecturer::create(['code' => $code] + $attributes);
                    $report['created']++;
                }
            }
        };

        DB::beginTransaction();
        try {
            $apply();
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $dryRun ? DB::rollBack() : DB::commit();

        return $report;
    }

    /** Excel and CSV both drop the leading 0 of a phone number typed as a number: put it back. */
    private function phone(mixed $value): ?string
    {
        $phone = CellValue::phone($value);

        return $phone !== null && preg_match('/^[1-9]\d{7,8}$/', $phone) ? '0'.$phone : $phone;
    }

    /** @return array<int, string> column index => field */
    private function mapHeaders(array $row): array
    {
        $map = [];
        foreach ($row as $col => $value) {
            $key = mb_strtolower(trim((string) CellValue::text($value)));
            if (isset(self::HEADERS[$key]) && ! in_array(self::HEADERS[$key], $map, true)) {
                $map[$col] = self::HEADERS[$key];
            }
        }

        return $map;
    }

    /** @return list<list<mixed>> */
    private function readFirstSheet(string $path, string $extension): array
    {
        $reader = in_array(strtolower($extension), ['csv', 'txt'], true) ? new CsvReader : new XlsxReader;
        $reader->open($path);
        $rows = [];
        try {
            foreach ($reader->getSheetIterator() as $sheet) {
                foreach ($sheet->getRowIterator() as $row) {
                    $rows[] = array_map(fn ($cell) => $cell->getValue(), $row->getCells());
                }
                break;
            }
        } finally {
            $reader->close();
        }

        return $rows;
    }
}
