<?php

namespace App\Services\Setup;

use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use App\Services\Students\CellValue;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use OpenSpout\Writer\CSV\Writer as CsvWriter;
use Throwable;

/**
 * Academic Setup as spreadsheets: one sheet per list in an .xlsx workbook, or one list per .csv.
 *
 * Works on the same document as AcademicSetupTransfer (export() / import()), so the rules for
 * matching rows (code, else English name) and linking lists (faculty, major, shift, campus by
 * code or English name) are the same as the JSON transfer.
 */
class AcademicSetupSheets
{
    /** Extra columns per list: field => header. Shared columns come first, Active / Sort order last. */
    private const EXTRA = [
        'campuses' => [],
        'faculties' => [],
        'majors' => ['faculty' => 'Faculty'],
        'degree_types' => ['duration_years' => 'Years'],
        'shifts' => [],
        'provinces' => ['kind' => 'Kind'],
        'batches' => ['start_year' => 'Start year'],
        'intakes' => ['start_date' => 'Start date'],
        'academic_years' => ['start_year' => 'Start year', 'end_year' => 'End year', 'is_current' => 'Current'],
        'class_groups' => ['major' => 'Major', 'shift' => 'Shift', 'campus' => 'Campus', 'year_level' => 'Year'],
    ];

    private const TITLES = [
        'faculties' => 'Faculties',
        'majors' => 'Majors',
        'batches' => 'Batches',
        'intakes' => 'Intakes',
        'academic_years' => 'Academic years',
        'class_groups' => 'Groups',
        'degree_types' => 'Degree types',
        'shifts' => 'Shifts',
        'provinces' => 'Provinces',
        'campuses' => 'Campuses',
        'courses' => 'Courses',
        'foundation_courses' => 'Foundation courses',
    ];

    /** Lists without the shared name columns (see CourseListsTransfer): field => header. */
    private const COURSE_LISTS = [
        'courses' => ['code' => 'Code', 'title' => 'Title', 'title_kh' => 'Khmer title', 'credits' => 'Credits'],
        'foundation_courses' => [
            'batch' => 'Batch', 'major' => 'Major', 'faculty' => 'Faculty', 'course' => 'Course code',
            'semester_no' => 'Semester', 'is_oriented' => 'Oriented', 'sort_order' => 'Sort order',
        ],
    ];

    private const COURSE_REQUIRED = ['courses' => ['code', 'title'], 'foundation_courses' => ['batch', 'major', 'course', 'semester_no']];

    /** Header aliases accepted on import (normalized) => field. */
    private const ALIASES = [
        'code' => 'code',
        'english name' => 'name_en', 'name en' => 'name_en', 'name_en' => 'name_en', 'name' => 'name_en', 'english' => 'name_en',
        'khmer name' => 'name_kh', 'name kh' => 'name_kh', 'name_kh' => 'name_kh', 'khmer' => 'name_kh',
        'active' => 'is_active', 'is_active' => 'is_active', 'is active' => 'is_active',
        'sort order' => 'sort_order', 'sort_order' => 'sort_order', 'order' => 'sort_order',
        'kind' => 'kind', 'faculty' => 'faculty', 'major' => 'major', 'majors' => 'major', 'shift' => 'shift', 'campus' => 'campus',
        'years' => 'duration_years', 'duration' => 'duration_years', 'duration_years' => 'duration_years', 'duration years' => 'duration_years',
        'start year' => 'start_year', 'start_year' => 'start_year',
        'end year' => 'end_year', 'end_year' => 'end_year',
        'start date' => 'start_date', 'start_date' => 'start_date', 'start' => 'start_date',
        'end date' => 'end_date', 'end_date' => 'end_date', 'end' => 'end_date',
        'current' => 'is_current', 'is_current' => 'is_current', 'current year' => 'is_current',
        'year' => 'year_level', 'year level' => 'year_level', 'year_level' => 'year_level',
    ];

    /** Older academic year sheets have Start date / End date columns: only their year is used. */
    private const YEAR_FROM_DATE = ['start_date' => 'start_year', 'end_date' => 'end_year'];

    private const DATE_FIELDS = ['start_date'];

    private const INT_FIELDS = ['duration_years', 'start_year', 'end_year', 'year_level'];

    private const BOOL_FIELDS = ['is_active', 'is_current'];

    /** Problems found while reading: list of [sheet, row, message]. */
    public array $problems = [];

    /** Sheets in the workbook that match no list. */
    public array $ignoredSheets = [];

    public function __construct(private AcademicSetupTransfer $transfer = new AcademicSetupTransfer) {}

    /**
     * Every list, keyed by sheet key: "faculties", ..., "options.student_status".
     *
     * @return array<string, string> key => sheet title
     */
    public static function lists(): array
    {
        $lists = self::TITLES;
        foreach (config('students.option_types') as $type => $option) {
            $lists["options.{$type}"] = $option['en'];
        }

        return $lists;
    }

    /**
     * Finds the list a sheet name or list id refers to: "Majors", "majors", "class-groups",
     * "Groups", "student_status", "options.student_status", "Semester status"...
     */
    public static function listKey(?string $name): ?string
    {
        $normalize = fn (string $s) => preg_replace('/[\s_\-.\/]+/u', ' ', mb_strtolower(trim($s)));
        $wanted = $normalize((string) $name);
        if ($wanted === '') {
            return null;
        }

        foreach (self::lists() as $key => $title) {
            $candidates = [$key, $title, str_starts_with($key, 'options.') ? substr($key, 8) : null];
            foreach (array_filter($candidates) as $candidate) {
                if ($normalize($candidate) === $wanted) {
                    return $key;
                }
            }
        }

        // Labels used on the Academic Setup screen.
        return ['class groups' => 'class_groups', 'majors skills' => 'majors', 'status' => 'options.student_status'][$wanted] ?? null;
    }

    // ---- Export -------------------------------------------------------------------------------

    /** Writes every list to one .xlsx workbook (one sheet per list). $template = headers only. */
    public function writeXlsx(string $path, bool $template = false): void
    {
        $data = $template ? [] : $this->transfer->export();
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $first = true;
        foreach (self::lists() as $key => $title) {
            // The sheet name is how import finds the list again, so it is set exactly as before.
            $sheet = $first ? ExcelSheet::first($writer, $title) : ExcelSheet::next($writer, $title);
            $first = false;

            $columns = $this->columns($key);
            $sheet->header(array_values($columns));
            foreach ($this->rowsOf($data, $key) as $row) {
                $sheet->row($this->cells($row, $columns));
            }
            $sheet->finish();
        }

        $writer->close();
    }

    /** Writes one list to .csv (UTF-8 with BOM, so Excel shows Khmer correctly). */
    public function writeCsv(string $path, string $key, bool $template = false): void
    {
        $data = $template ? [] : $this->transfer->export();
        $writer = new CsvWriter;
        $writer->openToFile($path);

        $columns = $this->columns($key);
        $writer->addRow(ExcelFormat::valueRow(array_values($columns)));
        foreach ($this->rowsOf($data, $key) as $row) {
            $writer->addRow(ExcelFormat::valueRow($this->cells($row, $columns)));
        }

        $writer->close();
    }

    // ---- Import -------------------------------------------------------------------------------

    /**
     * Reads a workbook / CSV into the AcademicSetupTransfer document.
     *
     * $list is the list a CSV (or a workbook with one unnamed sheet) is loaded into.
     *
     * @throws \InvalidArgumentException when the file cannot be read or has nothing to import
     */
    public function read(string $path, string $extension, ?string $list = null): array
    {
        $this->problems = [];
        $this->ignoredSheets = [];
        $isCsv = strtolower($extension) === 'csv';
        $reader = $isCsv ? new CsvReader : new XlsxReader;

        try {
            $reader->open($path);
        } catch (Throwable) {
            throw new \InvalidArgumentException('The file could not be opened. Upload an .xlsx, .csv or .json file.');
        }

        $data = ['format' => AcademicSetupTransfer::FORMAT_VERSION, 'options' => []];
        $found = 0;

        try {
            $sheets = [];
            foreach ($reader->getSheetIterator() as $sheet) {
                $sheets[] = [$sheet->getName(), $this->sheetValues($sheet->getRowIterator())];
            }
        } finally {
            $reader->close();
        }

        foreach ($sheets as [$name, $rows]) {
            $key = $isCsv ? $list : (self::listKey($name) ?? (count($sheets) === 1 ? $list : null));
            if ($key === null) {
                if ($rows !== []) {
                    $this->ignoredSheets[] = $name;
                }

                continue;
            }

            $label = self::lists()[$key];
            $parsed = isset(self::COURSE_LISTS[$key])
                ? $this->parseCourseSheet($label, $key, $rows)
                : $this->parseSheet($label, $key, $rows);
            if ($parsed === null) {
                continue;
            }
            $found++;

            if (str_starts_with($key, 'options.')) {
                $data['options'][substr($key, 8)] = $parsed;
            } else {
                $data[$key] = $parsed;
            }
        }

        if ($isCsv && $list === null) {
            throw new \InvalidArgumentException('A CSV file holds one list: choose which list it is for.');
        }
        if ($found === 0) {
            throw new \InvalidArgumentException($this->ignoredSheets
                ? 'No sheet matches an Academic Setup list. Name each sheet after its list (Faculties, Majors, Batches...) or download the template.'
                : 'The file is empty.');
        }

        return $data;
    }

    /** @return list<list<mixed>> */
    private function sheetValues(iterable $rows): array
    {
        $values = [];
        foreach ($rows as $row) {
            /** @var Row $row */
            $values[] = array_map(fn ($cell) => $cell->getValue(), $row->getCells());
        }

        return $values;
    }

    /** One sheet's rows => document rows, or null when the sheet has no header row. */
    private function parseSheet(string $label, string $key, array $rows): ?array
    {
        $header = array_shift($rows);
        if ($header === null) {
            return null;
        }

        $allowed = array_keys($this->columns($key));
        $map = [];
        foreach ($header as $index => $raw) {
            $field = self::ALIASES[preg_replace('/\s+/u', ' ', mb_strtolower(trim((string) $raw)))] ?? null;
            if ($key === 'academic_years') {
                $field = self::YEAR_FROM_DATE[$field] ?? $field;
            }
            if ($field !== null && in_array($field, $allowed, true) && ! in_array($field, $map, true)) {
                $map[$index] = $field;
            }
        }

        if (! in_array('name_en', $map, true)) {
            $this->problems[] = [$label, 1, 'No "English name" column, so this sheet was not imported.'];

            return null;
        }

        $result = [];
        foreach ($rows as $i => $values) {
            $rowNumber = $i + 2; // header is row 1
            $row = [];
            foreach ($map as $index => $field) {
                $row[$field] = $values[$index] ?? null;
            }
            if (array_filter($row, fn ($v) => CellValue::text($v) !== null) === []) {
                continue; // blank line
            }

            $clean = $this->cleanRow($label, $key, $rowNumber, $row);
            if ($clean !== null) {
                $result[] = $clean;
            }
        }

        return $result;
    }

    /** Courses / Foundation courses: cells as text. CourseListsTransfer checks the values, as it does for JSON. */
    private function parseCourseSheet(string $label, string $key, array $rows): ?array
    {
        $header = array_shift($rows);
        if ($header === null) {
            return null;
        }

        $normalize = fn (mixed $value) => preg_replace('/\s+/u', ' ', mb_strtolower(trim((string) $value)));
        $fields = [];
        foreach (self::COURSE_LISTS[$key] as $field => $title) {
            $fields[$normalize($title)] = $field;
        }
        $map = array_filter(array_map(fn ($raw) => $fields[$normalize($raw)] ?? null, $header));

        $missing = array_diff(self::COURSE_REQUIRED[$key], $map);
        if ($missing) {
            $names = implode(', ', array_map(fn ($field) => self::COURSE_LISTS[$key][$field], $missing));
            $this->problems[] = [$label, 1, "Missing column: {$names}. This sheet was not imported."];

            return null;
        }

        $result = [];
        foreach ($rows as $values) {
            $row = [];
            foreach ($map as $index => $field) {
                $row[$field] = CellValue::text($values[$index] ?? null);
            }
            if (array_filter($row, fn ($v) => $v !== null) === []) {
                continue; // blank line
            }
            if ($key === 'foundation_courses') {
                $row['is_oriented'] = $this->bool($row['is_oriented'] ?? null) ?? false;
            }
            $result[] = array_filter($row, fn ($v) => $v !== null);
        }

        return $result;
    }

    private function cleanRow(string $label, string $key, int $rowNumber, array $row): ?array
    {
        $problem = fn (string $message) => $this->problems[] = [$label, $rowNumber, $message];

        $clean = [
            'code' => CellValue::text($row['code'] ?? null),
            'name_en' => CellValue::text($row['name_en'] ?? null),
            'name_kh' => CellValue::text($row['name_kh'] ?? null),
        ];

        if ($clean['name_en'] === null) {
            $problem('English name is empty; row skipped.');

            return null;
        }
        if (mb_strlen($clean['name_en']) > 255 || mb_strlen((string) $clean['name_kh']) > 255) {
            $problem('Name is longer than 255 characters; row skipped.');

            return null;
        }
        if ($clean['code'] !== null && mb_strlen($clean['code']) > 30) {
            $problem("Code \"{$clean['code']}\" is longer than 30 characters; row skipped.");

            return null;
        }
        if (str_starts_with($key, 'options.')) {
            if ($clean['code'] === null) {
                $problem("\"{$clean['name_en']}\" has no code. Options need one (e.g. retake_subject); row skipped.");

                return null;
            }
            if (! preg_match('/^[a-z0-9_]+$/', $clean['code'])) {
                $problem("Code \"{$clean['code']}\" may only use lowercase letters, digits and _; row skipped.");

                return null;
            }
        }

        $active = array_key_exists('is_active', $row) ? $this->bool($row['is_active']) : true;
        $clean['is_active'] = $active ?? true;
        $sort = CellValue::integer($row['sort_order'] ?? null);
        if ($sort !== null) {
            $clean['sort_order'] = min($sort, 65000);
        }

        foreach (array_keys(self::EXTRA[$key] ?? []) as $field) {
            $value = $row[$field] ?? null;
            if (in_array($field, self::DATE_FIELDS, true)) {
                $date = CellValue::date($value);
                if ($date === null && CellValue::text($value) !== null) {
                    $problem("{$this->header($key, $field)} \"".CellValue::text($value).'" is not a date; left blank.');
                }
                $clean[$field] = $date?->toDateString();
            } elseif (in_array($field, self::INT_FIELDS, true)) {
                // A date in a year column of an academic year (older sheets): keep its year. Plain "2026" stays a number.
                if ($key === 'academic_years' && CellValue::integer($value) === null) {
                    $value = CellValue::date($value)?->year ?? $value;
                }
                $clean[$field] = $this->integer($label, $rowNumber, $key, $field, $value);
            } elseif (in_array($field, self::BOOL_FIELDS, true)) {
                $clean[$field] = $this->bool($value) ?? false;
            } else {
                $clean[$field] = CellValue::text($value); // a reference: code or English name
            }
        }

        if ($key === 'majors' && $clean['faculty'] === null) {
            $problem("Major \"{$clean['name_en']}\" has no faculty; row skipped.");

            return null;
        }

        return $clean;
    }

    private function integer(string $label, int $rowNumber, string $key, string $field, mixed $value): ?int
    {
        if (CellValue::text($value) === null) {
            return null;
        }
        [$min, $max] = match ($field) {
            'duration_years' => [1, 10],
            'start_year', 'end_year' => [1950, 2100],
            'year_level' => [1, (int) config('students.max_year_level')],
        };
        $int = CellValue::integer($value) ?? CellValue::ordinal($value);
        if ($int === null || $int < $min || $int > $max) {
            $this->problems[] = [$label, $rowNumber, "{$this->header($key, $field)} \"".CellValue::text($value)."\" must be a number from {$min} to {$max}; left blank."];

            return null;
        }

        return $int;
    }

    private function bool(mixed $value): ?bool
    {
        if (is_bool($value)) {
            return $value;
        }
        $text = mb_strtolower((string) CellValue::text($value));

        return match (true) {
            $text === '' => null,
            in_array($text, ['yes', 'y', 'true', '1', 'active', 'x', '✓'], true) => true,
            in_array($text, ['no', 'n', 'false', '0', 'inactive'], true) => false,
            default => null,
        };
    }

    // ---- Shared -------------------------------------------------------------------------------

    /** @return array<string, string> field => header */
    private function columns(string $key): array
    {
        return self::COURSE_LISTS[$key] ?? [
            'code' => 'Code',
            'name_en' => 'English name',
            'name_kh' => 'Khmer name',
            ...(self::EXTRA[$key] ?? []),
            'is_active' => 'Active',
            'sort_order' => 'Sort order',
        ];
    }

    private function header(string $key, string $field): string
    {
        return $this->columns($key)[$field] ?? $field;
    }

    private function rowsOf(array $data, string $key): array
    {
        return str_starts_with($key, 'options.')
            ? ($data['options'][substr($key, 8)] ?? [])
            : ($data[$key] ?? []);
    }

    private function cells(array $row, array $columns): array
    {
        return array_map(function (string $field) use ($row) {
            $value = $row[$field] ?? null;

            return is_bool($value) ? ($value ? 'Yes' : 'No') : $value;
        }, array_keys($columns));
    }
}
