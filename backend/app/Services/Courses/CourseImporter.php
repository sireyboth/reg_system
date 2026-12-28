<?php

namespace App\Services\Courses;

use App\Models\Course;
use App\Services\Students\CellValue;
use Illuminate\Support\Facades\DB;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * Reads a course list (first sheet): Code, Title, Khmer title (optional), Credits. Headers are matched by name, in any order.
 * Codes that already exist are skipped, never updated: a title is changed from the Courses page only
 * (the same rule as saving scores, see CourseResolver).
 */
class CourseImporter
{
    /** Accepted header (lower case) => field. */
    private const HEADERS = [
        'code' => 'code', 'course code' => 'code', 'subject code' => 'code', 'លេខកូដ' => 'code', 'កូដ' => 'code',
        'title' => 'title', 'course title' => 'title', 'course' => 'title', 'course name' => 'title', 'name' => 'title',
        'subject' => 'title', 'subject name' => 'title', 'ឈ្មោះមុខវិជ្ជា' => 'title', 'មុខវិជ្ជា' => 'title',
        'khmer title' => 'title_kh', 'title khmer' => 'title_kh', 'khmer name' => 'title_kh', 'ចំណងជើងខ្មែរ' => 'title_kh', 'ឈ្មោះជាភាសាខ្មែរ' => 'title_kh',
        'credits' => 'credits', 'credit' => 'credits', 'ក្រេឌីត' => 'credits',
    ];

    private const BATCH = 500;

    /**
     * @return array{dry_run: bool, fatal: ?string, total_rows: int, created: int, existing: int, skipped: int, problems: list<array{row: int, message: string}>}
     */
    public function import(string $path, string $extension, ?int $userId, bool $dryRun = false): array
    {
        $report = ['dry_run' => $dryRun, 'fatal' => null, 'total_rows' => 0, 'created' => 0, 'existing' => 0, 'skipped' => 0, 'problems' => []];

        try {
            $rows = $this->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }

        $headerIndex = null;
        $map = [];
        foreach ($rows as $i => $row) {
            $map = $this->mapHeaders($row);
            if (in_array('code', $map, true) && in_array('title', $map, true)) {
                $headerIndex = $i;
                break;
            }
        }
        if ($headerIndex === null) {
            return ['fatal' => 'No header row found. The file needs the columns "Code" and "Title" (and optionally "Credits").'] + $report;
        }

        // Validate every row first, then compare the valid codes with the catalogue in one query.
        $valid = [];
        $seen = [];
        foreach (array_slice($rows, $headerIndex + 1, null, true) as $i => $row) {
            $values = [];
            foreach ($map as $col => $field) {
                $values[$field] = CellValue::text($row[$col] ?? null);
            }
            if (array_filter($values) === []) {
                continue;
            }

            $report['total_rows']++;
            $line = $i + 1;
            $code = Course::normalizeCode($values['code'] ?? null);
            $title = Course::normalizeTitle($values['title'] ?? null);

            $problem = match (true) {
                $code === '' => 'Code is empty.',
                mb_strlen($code) > 30 => "Code {$code} is longer than 30 characters.",
                $title === '' => "Course {$code} has no title.",
                mb_strlen($title) > 255 => "Title of {$code} is longer than 255 characters.",
                mb_strlen(Course::normalizeTitle($values['title_kh'] ?? null)) > 255 => "Khmer title of {$code} is longer than 255 characters.",
                isset($seen[$code]) => "Code {$code} is already on row {$seen[$code]}.",
                default => null,
            };
            $credits = null;
            if (! $problem) {
                [$credits, $problem] = $this->credits($values['credits'] ?? null, $code);
            }
            if ($problem) {
                $report['skipped']++;
                $report['problems'][] = ['row' => $line, 'message' => $problem];

                continue;
            }

            $seen[$code] = $line;
            $valid[$code] = ['code' => $code, 'title' => $title, 'title_kh' => Course::normalizeTitle($values['title_kh'] ?? null) ?: null, 'credits' => $credits];
        }

        $existing = [];
        foreach (array_chunk(array_keys($valid), self::BATCH) as $codes) {
            array_push($existing, ...Course::whereIn('code', $codes)->pluck('code')->all());
        }
        $report['existing'] = count($existing);
        $toCreate = array_diff_key($valid, array_flip($existing));
        $report['created'] = count($toCreate);

        if (! $dryRun && $toCreate) {
            $now = now();
            DB::transaction(function () use ($toCreate, $userId, $now) {
                foreach (array_chunk(array_values($toCreate), self::BATCH) as $chunk) {
                    Course::insert(array_map(fn ($c) => $c + [
                        'source' => Course::SOURCE_MANUAL, 'created_by' => $userId, 'updated_by' => $userId, 'created_at' => $now, 'updated_at' => $now,
                    ], $chunk));
                }
            });
        }

        return $report;
    }

    /**
     * Blank credits use the default (as the score page does). The column keeps one decimal (decimal(4,1)).
     *
     * @return array{0: ?float, 1: ?string} credits, problem
     */
    private function credits(?string $text, string $code): array
    {
        if ($text === null) {
            return [(float) config('students.grading.default_credits'), null];
        }
        $text = str_replace(',', '.', $text);
        if (! is_numeric($text) || (float) $text <= 0 || (float) $text > 30) {
            return [null, "Credits of {$code} must be a number above 0 and up to 30 (found \"{$text}\")."];
        }

        return [round((float) $text, 1), null];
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
