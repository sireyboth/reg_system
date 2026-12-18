<?php

namespace App\Services\Setup;

use App\Http\Controllers\Setup\CurriculumSubjectController;
use App\Models\Batch;
use App\Models\CurriculumSubject;
use App\Models\DegreeType;
use App\Models\Major;
use App\Services\Students\CellValue;
use Illuminate\Support\Facades\DB;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * Reads a subject list (first sheet) into curriculum_subjects. Headers are matched by name in any order.
 * Major, degree type and batches are matched by code or English name. A row whose code, major, degree and
 * first batch already exist updates that subject; the same business rules as the form apply to every row.
 */
class SubjectImporter
{
    public const TEMPLATE_HEADERS = ['Code', 'English name', 'Khmer name', 'Major', 'Degree', 'Semester', 'Order', 'Credits', 'Special', 'From batch', 'To batch', 'Active'];

    /** Accepted header (lower case) => field. */
    private const HEADERS = [
        'code' => 'code', 'subject code' => 'code',
        'english name' => 'name_en', 'name' => 'name_en', 'name en' => 'name_en', 'subject' => 'name_en', 'name_en' => 'name_en',
        'khmer name' => 'name_kh', 'name kh' => 'name_kh', 'name_kh' => 'name_kh',
        'major' => 'major', 'degree' => 'degree', 'degree type' => 'degree',
        'semester' => 'semester', 'order' => 'display_order', 'display order' => 'display_order', 'display_order' => 'display_order',
        'credits' => 'credits', 'credit' => 'credits',
        'special' => 'is_special', 'is special' => 'is_special', 'is_special' => 'is_special',
        'from batch' => 'from_batch', 'from_batch' => 'from_batch', 'to batch' => 'to_batch', 'to_batch' => 'to_batch',
        'active' => 'is_active', 'is active' => 'is_active', 'is_active' => 'is_active',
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
            if (array_diff(['code', 'name_en', 'major', 'degree', 'semester'], $map) === []) {
                $headerIndex = $i;
                break;
            }
        }
        if ($headerIndex === null) {
            return ['fatal' => 'No header row found. The file needs the columns Code, English name, Major, Degree and Semester.'] + $report;
        }

        // Lists are read once, so a 400-row file does not run 4 queries per row.
        $majors = $this->index(Major::all());
        $degrees = $this->index(DegreeType::all());
        $batches = $this->index(Batch::all());

        DB::beginTransaction();
        try {
            foreach (array_slice($rows, $headerIndex + 1, null, true) as $i => $row) {
                $values = [];
                foreach ($map as $col => $field) {
                    $values[$field] = CellValue::text($row[$col] ?? null);
                }
                if (array_filter($values) === []) {
                    continue;
                }
                $report['total_rows']++;

                $error = $this->saveRow($values, $majors, $degrees, $batches, $created);
                if ($error) {
                    $report['skipped']++;
                    $report['problems'][] = ['row' => $i + 1, 'message' => $error];
                } else {
                    $created ? $report['created']++ : $report['updated']++;
                }
            }
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $dryRun ? DB::rollBack() : DB::commit();

        return $report;
    }

    /** Returns an error message, or null when the row was saved (sets $created). */
    private function saveRow(array $v, array $majors, array $degrees, array $batches, ?bool &$created): ?string
    {
        $code = $v['code'] ?? null;
        if (! $code || empty($v['name_en'])) {
            return 'Code and English name are required.';
        }
        $major = $majors[mb_strtolower($v['major'] ?? '')] ?? null;
        if (! $major) {
            return "Subject {$code}: major \"{$v['major']}\" was not found.";
        }
        $degree = $degrees[mb_strtolower($v['degree'] ?? '')] ?? null;
        if (! $degree) {
            return "Subject {$code}: degree \"{$v['degree']}\" was not found.";
        }
        $semesterNo = CurriculumSubject::semesterNo($v['semester'] ?? '');
        if (! $semesterNo) {
            return "Subject {$code}: semester must be Y1S1 ... Y4S2.";
        }

        $links = [];
        foreach (['from_batch' => 'from_batch_id', 'to_batch' => 'to_batch_id'] as $field => $column) {
            $links[$column] = null;
            if (! empty($v[$field])) {
                $links[$column] = $batches[mb_strtolower($v[$field])] ?? null;
                if (! $links[$column]) {
                    return "Subject {$code}: batch \"{$v[$field]}\" was not found.";
                }
            }
        }

        $credits = isset($v['credits']) ? str_replace(',', '.', $v['credits']) : null;
        if ($credits !== null && (! is_numeric($credits) || $credits < 0 || $credits > 30)) {
            return "Subject {$code}: credits must be a number from 0 to 30.";
        }
        $order = $v['display_order'] ?? null;
        if ($order !== null && ! ctype_digit($order)) {
            return "Subject {$code}: order must be a whole number.";
        }

        $data = [
            'code' => $code,
            'name_en' => $v['name_en'],
            'name_kh' => $v['name_kh'] ?? null,
            'major_id' => $major,
            'degree_type_id' => $degree,
            'semester' => CurriculumSubject::semesterLabel($semesterNo),
            'semester_no' => $semesterNo,
            'credits' => $credits ?? config('students.grading.default_credits'),
            'is_special' => $this->yes($v['is_special'] ?? null, false),
            'is_active' => $this->yes($v['is_active'] ?? null, true),
            ...$links,
        ];

        $existing = CurriculumSubject::query()->where('code', $code)->where('major_id', $major)->where('degree_type_id', $degree)
            ->when($links['from_batch_id'], fn ($q, $b) => $q->where('from_batch_id', $b), fn ($q) => $q->whereNull('from_batch_id'))
            ->first();

        $errors = CurriculumSubjectController::businessErrors($data, $existing?->id);
        if ($errors) {
            return "Subject {$code}: ".implode(' ', $errors);
        }

        $data['display_order'] = $order !== null ? (int) $order : ($existing?->display_order ?? 1 + (int) CurriculumSubject::query()
            ->where('major_id', $major)->where('degree_type_id', $degree)->where('semester_no', $semesterNo)->max('display_order'));

        $created = ! $existing;
        $existing ? $existing->update($data) : CurriculumSubject::create($data);

        return null;
    }

    private function yes(?string $value, bool $default): bool
    {
        if ($value === null) {
            return $default;
        }

        return in_array(mb_strtolower($value), ['1', 'yes', 'y', 'true', 'x', '✓'], true);
    }

    /** code / English name (lower case) => id. */
    private function index(iterable $models): array
    {
        $index = [];
        foreach ($models as $m) {
            foreach ([$m->code, $m->name_en] as $key) {
                if ($key) {
                    $index[mb_strtolower($key)] = $m->id;
                }
            }
        }

        return $index;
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
