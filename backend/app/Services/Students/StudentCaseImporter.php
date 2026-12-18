<?php

namespace App\Services\Students;

use App\Models\LookupOption;
use App\Models\Student;
use App\Models\StudentProblem;
use App\Models\StudentRetake;
use DateTimeInterface;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * Imports the two extra sheets of the registration workbook, which are kept out of the official data:
 *
 * - "Retake & Add Subject": each semester column (Y1S1 ... Y5S2) marked "Retake Subject" or
 *   "Add Subject" becomes one retake / add line for that year and semester. The sheet has no subject
 *   names (they are only written in the note), so the subject is left blank and the note is copied
 *   onto the line; staff fill the subject in later. "Studied with batch" is chosen at upload: the
 *   batch whose file the sheet came from.
 * - "Student's Problem": each row becomes one open problem. The note says which semesters were
 *   marked "Other", followed by the sheet's note.
 *
 * The student is matched by ID (when the ID is in several majors, also by major). Rows for unknown
 * students are rejected and can be downloaded, unless "register students" is ticked: then they are
 * registered from the row first (see withStudents()). Lines / problems that are
 * already there are skipped, so the same file can be imported twice safely.
 * Same layout and report as the student import; a dry run saves nothing.
 */
class StudentCaseImporter
{
    private ImportReport $report;

    /** @var array<string, string> normalized status text => term_status code */
    private array $statusCodes = [];

    private const RETAKE_TYPES = ['retake_subject' => 'retake', 'add_subject' => 'add'];

    /** $createStudents: see withStudents(). */
    public function importRetakes(string $path, string $extension, bool $dryRun, ?int $withBatchId, ?int $userId, bool $createStudents = false): ImportReport
    {
        $this->report = new ImportReport($dryRun, 'create');
        $rows = $this->readSheet($path, $extension, 'retake', 'Retake & Add Subject');
        if ($rows === null) {
            return $this->report;
        }

        $this->withStudents(
            $rows, $createStudents, $userId,
            fn (array $row) => collect($this->terms($row['fields']))->contains(fn ($t) => isset(self::RETAKE_TYPES[$t[2]])),
            fn (array $students) => $this->saveRetakes($rows, $students, $withBatchId, $userId),
        );

        return $this->report;
    }

    /** $createStudents: see withStudents(). */
    public function importProblems(string $path, string $extension, bool $dryRun, ?int $userId, bool $createStudents = false): ImportReport
    {
        $this->report = new ImportReport($dryRun, 'create');
        $rows = $this->readSheet($path, $extension, 'problem', "Student's Problem");
        if ($rows === null) {
            return $this->report;
        }

        $this->withStudents(
            $rows, $createStudents, $userId,
            fn (array $row) => $this->problemNote($row) !== '',
            fn (array $students) => $this->saveProblems($rows, $students, $userId),
        );

        return $this->report;
    }

    /**
     * Matches the rows to registered students, then calls $save(row number => student id).
     *
     * With $createStudents, a row whose Student ID is not registered at all is first registered as a
     * new student from the same row (the sheets have the student sheet's columns), with every check
     * of the student import. Only rows with something to save ($hasWork) register a student. It all
     * runs in one transaction, rolled back for a dry run, so the preview shows exactly what happens.
     */
    private function withStudents(array $rows, bool $createStudents, ?int $userId, callable $hasWork, callable $save): void
    {
        if (! $createStudents) {
            $save($this->matchStudents($rows));

            return;
        }

        DB::beginTransaction();
        try {
            $unknown = [];
            $students = $this->matchStudents($rows, $unknown);
            $register = [];
            foreach ($unknown as $row) {
                if ($hasWork($row)) {
                    $register[] = $row;
                } else {
                    // Nothing to add for it, so no reason to register it: reported as before.
                    $this->rejectUnknown($row);
                }
            }
            if ($register !== []) {
                $students += $this->registerStudents($register, $userId);
            }
            $save($students);
            $this->report->dryRun ? DB::rollBack() : DB::commit();
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }
    }

    private function saveRetakes(array $rows, array $students, ?int $withBatchId, ?int $userId): void
    {
        $types = self::RETAKE_TYPES;

        // Lines already saved without a subject (= imported before), to skip them on a second import.
        $existing = StudentRetake::query()
            ->whereIn('student_id', array_unique(array_filter($students)))
            ->whereNull('subject')
            ->get(['student_id', 'type', 'year_level', 'semester'])
            ->mapWithKeys(fn ($l) => ["{$l->student_id}|{$l->type}|{$l->year_level}|{$l->semester}" => true])
            ->all();

        $insert = [];
        $now = now();
        foreach ($rows as $row) {
            $student = $students[$row['number']] ?? null;
            if (! $student) {
                continue; // rejected in matchStudents()
            }

            $lines = [];
            $skipped = [];
            foreach ($this->terms($row['fields']) as [$year, $semester, $code, $label]) {
                if (! isset($types[$code])) {
                    continue;
                }
                $key = "{$student}|{$types[$code]}|{$year}|{$semester}";
                if (isset($existing[$key])) {
                    $skipped[] = "Y{$year}S{$semester} {$label} is already in the system; skipped.";

                    continue;
                }
                $existing[$key] = true;
                $lines[] = [
                    'student_id' => $student, 'type' => $types[$code], 'year_level' => $year, 'semester' => $semester,
                    'subject' => null, 'with_batch_id' => $withBatchId, 'note' => $row['note'],
                    'created_by' => $userId, 'created_at' => $now, 'updated_at' => $now,
                ];
            }

            if ($lines === [] && $skipped === []) {
                $this->reject($row, 'No semester is marked "Retake Subject" or "Add Subject".');

                continue;
            }
            $this->report->created += count($lines);
            $this->report->addWarnings($row['number'], $row['code'], $row['name'], $skipped);
            array_push($insert, ...$lines);
        }

        $this->save(fn () => collect($insert)->chunk(200)->each(fn ($chunk) => StudentRetake::query()->insert($chunk->all())));
    }

    private function saveProblems(array $rows, array $students, ?int $userId): void
    {
        $existing = StudentProblem::query()
            ->whereIn('student_id', array_unique(array_filter($students)))
            ->get(['student_id', 'note'])
            ->mapWithKeys(fn ($p) => ["{$p->student_id}|{$p->note}" => true])
            ->all();

        $insert = [];
        $now = now();
        foreach ($rows as $row) {
            $student = $students[$row['number']] ?? null;
            if (! $student) {
                continue;
            }

            $note = $this->problemNote($row);
            if ($note === '') {
                $this->reject($row, 'The row has no note and no semester marked "Other": nothing to record.');

                continue;
            }
            $note = mb_substr($note, 0, 2000);

            if (isset($existing["{$student}|{$note}"])) {
                $this->report->addWarnings($row['number'], $row['code'], $row['name'], ['The same problem is already in the system; skipped.']);

                continue;
            }
            $existing["{$student}|{$note}"] = true;
            $this->report->created++;
            $insert[] = ['student_id' => $student, 'note' => $note, 'created_by' => $userId, 'created_at' => $now, 'updated_at' => $now];
        }

        $this->save(fn () => collect($insert)->chunk(200)->each(fn ($chunk) => StudentProblem::query()->insert($chunk->all())));
    }

    /**
     * Registers the rows' students with the normal student import (create mode: duplicates, required
     * columns, campus access... are all checked). A row it refuses is rejected here with its reasons.
     *
     * @return array<int, int> row number => new student id
     */
    private function registerStudents(array $rows, ?int $userId): array
    {
        $studentReport = new ImportReport($this->report->dryRun, 'create');
        $created = (new StudentImporter('create', true, $userId))->importRows($rows, $studentReport);

        foreach ($studentReport->errors as $error) {
            $this->report->addError($error['row'], $error['student_code'], $error['name'], [
                "Student ID {$error['student_code']} was not in the student list and could not be registered:",
                ...$error['messages'],
            ], $error['values']);
        }
        $warnings = collect($studentReport->warnings)->keyBy('row');
        foreach ($rows as $row) {
            if (isset($created[$row['number']])) {
                $this->report->addWarnings($row['number'], $row['code'], $row['name'], [
                    'Was not in the student list: registered as a new student from this row.',
                    ...($warnings[$row['number']]['messages'] ?? []),
                ]);
            }
        }
        foreach ($studentReport->createdSetup as $list => $names) {
            foreach ($names as $name) {
                $this->report->addCreatedSetup($list, $name);
            }
        }
        $this->report->studentsCreated = count($created);

        return $created;
    }

    // ---- Reading ------------------------------------------------------------------------------------

    /**
     * The rows of the sheet whose name contains $nameHint ("retake" / "problem"); a file with a single
     * sheet (or a CSV) is read whatever its name. Null when the file can't be used (report->fatal set).
     *
     * @return list<array{number:int, fields:array<string,mixed>, values:list<?string>, code:?string, name:?string, note:?string}>|null
     */
    private function readSheet(string $path, string $extension, string $nameHint, string $sheetLabel): ?array
    {
        $reader = strtolower($extension) === 'csv' ? new CsvReader : new XlsxReader;
        try {
            $reader->open($path);
        } catch (Throwable) {
            $this->report->fatal = 'The file could not be opened. Upload an .xlsx or .csv file.';

            return null;
        }

        try {
            $sheets = [];
            foreach ($reader->getSheetIterator() as $sheet) {
                $sheets[] = $sheet->getName();
                if (str_contains(mb_strtolower($sheet->getName()), $nameHint)) {
                    return $this->readRows($sheet->getRowIterator());
                }
            }
            if (count($sheets) === 1) {
                foreach ($reader->getSheetIterator() as $sheet) {
                    return $this->readRows($sheet->getRowIterator());
                }
            }
            $this->report->fatal = "This file has no \"{$sheetLabel}\" sheet (it has: ".implode(', ', $sheets).').';

            return null;
        } finally {
            $reader->close();
        }
    }

    private function readRows(iterable $iterator): ?array
    {
        $columns = null;
        $rows = [];
        $number = 0;
        foreach ($iterator as $row) {
            /** @var Row $row */
            $number++;
            $values = array_map(fn ($cell) => $cell->getValue(), $row->getCells());

            if ($columns === null) {
                $columns = StudentSheet::mapHeaders($values);
                $this->report->headers = array_map(fn ($v) => $this->cellText($v), $values);
                if (! in_array('student_code', $columns, true)) {
                    $this->report->fatal = 'The first row has no "ID" column. Use the same columns as the student sheet.';

                    return null;
                }

                continue;
            }

            $fields = [];
            foreach ($columns as $index => $field) {
                $fields[$field] = $values[$index] ?? null;
            }
            if (CellValue::code($fields['student_code'] ?? null) === null && CellValue::text($fields['name_en'] ?? null) === null) {
                continue; // blank row
            }

            $this->report->totalRows++;
            $rows[] = [
                'number' => $number,
                'fields' => $fields,
                'values' => array_map(fn ($v) => $this->cellText($v), $values),
                'code' => CellValue::code($fields['student_code'] ?? null),
                'name' => CellValue::text($fields['name_en'] ?? null) ?? CellValue::text($fields['name_kh'] ?? null),
                // The sheet's note keeps its line breaks; CellValue::text would join them.
                'note' => $this->note($fields),
            ];
        }

        if ($columns === null) {
            $this->report->fatal = 'The sheet is empty.';

            return null;
        }

        return $rows;
    }

    /**
     * Row number => student id, for the rows whose student is registered. One query for the file.
     * IDs are compared as written first. Newer sheets pad IDs to 7 digits ("0022909") while older
     * records may not be padded (or the other way round), so an ID is also tried without its leading
     * zeros and padded to 7 digits. Lookup only: no saved ID is changed.
     *
     * @param  array|null  $unknown  given: rows whose ID is not registered at all are put here
     *                               (to be registered) instead of being rejected
     * @return array<int, int>
     */
    private function matchStudents(array $rows, ?array &$unknown = null): array
    {
        $codes = [];
        foreach ($rows as $row) {
            if ($row['code'] !== null) {
                array_push($codes, ...$this->codeVariants($row['code']));
            }
        }

        // CampusScope applies: a user limited to some campuses only matches those students.
        $byCode = Student::query()
            ->whereIn('student_code', array_values(array_unique(array_filter($codes))))
            ->with(['major:id,name_en', 'batch:id,code,name_en'])
            ->get(['id', 'student_code', 'major_id', 'batch_id'])
            ->groupBy('student_code');

        $matched = [];
        foreach ($rows as $row) {
            if ($row['code'] === null) {
                $this->reject($row, 'Student ID is missing.');

                continue;
            }
            $candidates = null;
            foreach ($this->codeVariants($row['code']) as $variant) {
                $candidates ??= $byCode->get($variant);
            }
            if ((! $candidates || $candidates->isEmpty()) && $unknown !== null) {
                $unknown[] = $row;

                continue;
            }
            if (! $candidates || $candidates->isEmpty()) {
                $this->rejectUnknown($row);

                continue;
            }

            if ($candidates->count() > 1) {
                $major = mb_strtolower((string) CellValue::text($row['fields']['major'] ?? null));
                $candidates = $candidates->filter(fn ($s) => mb_strtolower((string) $s->major?->name_en) === $major);
                // Same major in two batches (left and came back): the row's batch picks the registration.
                if ($candidates->count() > 1) {
                    $batch = mb_strtolower((string) CellValue::text($row['fields']['batch'] ?? null));
                    $candidates = $candidates->filter(fn ($s) => in_array($batch, [mb_strtolower((string) $s->batch?->code), mb_strtolower((string) $s->batch?->name_en)], true));
                }
                if ($candidates->count() !== 1) {
                    $this->reject($row, "Student ID {$row['code']} has more than one registration; the row's major and batch do not pick one of them.");

                    continue;
                }
            }

            $matched[$row['number']] = $candidates->first()->id;
        }

        return $matched;
    }

    /**
     * The row's semester statuses that are filled in.
     *
     * @return list<array{0:int, 1:int, 2:?string, 3:string}> [year, semester, status code, status as written]
     */
    private function terms(array $fields): array
    {
        if ($this->statusCodes === []) {
            foreach (LookupOption::query()->where('type', 'term_status')->get(['code', 'name_en', 'name_kh']) as $option) {
                foreach ([$option->code, $option->name_en, $option->name_kh] as $text) {
                    if ($text) {
                        $this->statusCodes[$this->key($text)] = $option->code;
                    }
                }
            }
        }

        $terms = [];
        foreach (StudentSheet::terms() as $term) {
            $label = CellValue::text($fields["term_status:{$term}"] ?? null);
            if ($label !== null) {
                $terms[] = [(int) $term[1], (int) $term[3], $this->statusCodes[$this->key($label)] ?? null, $label];
            }
        }

        return $terms;
    }

    // ---- Helpers ------------------------------------------------------------------------------------

    /** The semesters marked "Other", then the sheet's note; '' when the row has neither. */
    private function problemNote(array $row): string
    {
        $other = [];
        foreach ($this->terms($row['fields']) as [$year, $semester, $code]) {
            if ($code === 'other') {
                $other[] = "Y{$year}S{$semester}";
            }
        }

        return trim(($other ? 'Status "Other" in '.implode(', ', $other).'.' : '')."\n".($row['note'] ?? ''));
    }

    /** @return list<string> the ID as written, then without leading zeros, then padded to 7 digits */
    private function codeVariants(string $code): array
    {
        $bare = ltrim($code, '0');
        if ($bare === '' || ! ctype_digit($code)) {
            return [$code];
        }

        return array_values(array_unique([$code, $bare, str_pad($bare, 7, '0', STR_PAD_LEFT)]));
    }

    private function save(callable $write): void
    {
        if ($this->report->dryRun || $this->report->created === 0) {
            return;
        }
        DB::transaction($write);
    }

    private function reject(array $row, string $message): void
    {
        $this->report->addError($row['number'], $row['code'], $row['name'], [$message], $row['values']);
    }

    private function rejectUnknown(array $row): void
    {
        $this->reject($row, "Student ID {$row['code']} is not registered in the system (or is at a campus you can't access). Import the student first.");
    }

    private function note(array $fields): ?string
    {
        $parts = [];
        foreach (['note', 'note_extra'] as $field) {
            $value = $fields[$field] ?? null;
            if ($value !== null && ! $value instanceof DateTimeInterface) {
                $text = trim(str_replace(["\r\n", "\r"], "\n", (string) $value));
                if ($text !== '') {
                    $parts[] = $text;
                }
            }
        }

        return $parts ? implode("\n", $parts) : null;
    }

    private function cellText(mixed $value): ?string
    {
        if ($value instanceof DateTimeInterface) {
            return $value->format($value->format('H:i:s') === '00:00:00' ? 'Y-m-d' : 'Y-m-d H:i');
        }
        if ($value === null || $value === '') {
            return null;
        }

        return is_bool($value) ? ($value ? 'TRUE' : 'FALSE') : (string) $value;
    }

    private function key(string $value): string
    {
        return mb_strtolower(preg_replace('/[\s_]+/u', ' ', trim($value)));
    }
}
