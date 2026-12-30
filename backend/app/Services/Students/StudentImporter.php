<?php

namespace App\Services\Students;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\LookupModel;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Support\StudentCode;
use App\Support\StudentDuplicates;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\QueryException;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Str;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * Imports the student Excel sheet (see StudentSheet for the layout).
 *
 * - Every row is checked first; a row with an error is skipped and reported, the rest are saved.
 * - Rule (StudentDuplicates): one registration per ID + Major + Batch; the Status column does not count.
 *   Another batch = a new registration. Same ID + Major + Batch = the same registration, compared
 *   semester by semester: a semester filled twice is rejected, other semesters are combined into it.
 *   "create" mode only adds new semesters to an existing registration; "update" mode also overwrites
 *   its details and semesters with the row.
 * - Faculties, majors, batches... that are not in Academic Setup yet are created (unless
 *   $createMissing is false, then the row is rejected).
 * - A dry run does the whole import inside a transaction and rolls it back, so the preview
 *   shows exactly what a real import would do.
 * - Speed: on a hosted database every query is a network round trip, so new students are not
 *   saved one by one: they are collected and written CHUNK at a time, one INSERT per table.
 *   If the database refuses a chunk, that chunk is saved row by row to report the bad row.
 */
class StudentImporter
{
    private const CHUNK = 200;

    /** @var array<string, int>|null "ID|major|batch" => student id, every registration already saved (deleted ones too) */
    private ?array $registered = null;

    /** @var array<int, true> ids of the deleted registrations in $registered: they block a re-import */
    private array $trashedIds = [];

    /** @var list<array> new students checked and waiting to be written by flush() */
    private array $pending = [];

    /** @var list<array> rows for registrations already saved (update mode), waiting to be written by flush() */
    private array $pendingUpdates = [];

    /** @var array<string, array<string, LookupModel>> per list: normalized name/code => model */
    private array $index = [];

    /** @var array<string, array{row:int, semesters:list<string>}> "ID|major|batch" => first row and the semesters the file has filled so far */
    private array $seenInFile = [];

    private ImportReport $report;

    /** @var list<?string> the current row's cells as text, returned with a rejected row */
    private array $rowValues = [];

    /** @var array<int, int> row number => id of the student created from it */
    private array $createdIds = [];

    public function __construct(
        private string $mode = 'create',
        private bool $createMissing = true,
        private ?int $userId = null,
    ) {}

    public function import(string $path, bool $dryRun, string $extension = 'xlsx'): ImportReport
    {
        $this->report = new ImportReport($dryRun, $this->mode);
        $reader = strtolower($extension) === 'csv' ? new CsvReader : new XlsxReader;

        try {
            $reader->open($path);
        } catch (Throwable) {
            $this->report->fatal = 'The file could not be opened. Upload an .xlsx or .csv file.';

            return $this->report;
        }

        DB::beginTransaction();
        try {
            foreach ($reader->getSheetIterator() as $sheet) {
                $this->importSheet($sheet->getRowIterator());
                break; // first sheet only
            }
            if (! $this->report->fatal) {
                $this->flush();
            }
            $dryRun || $this->report->fatal ? DB::rollBack() : DB::commit();
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        } finally {
            $reader->close();
        }

        return $this->report;
    }

    /**
     * Registers rows another sheet already read (the Student's Problem sheet uses the same columns),
     * with every check of a normal import. Runs inside the caller's transaction: the caller commits,
     * or rolls back for a dry run.
     *
     * @param  list<array{number:int, fields:array<string,mixed>, values:list<?string>}>  $rows
     * @return array<int, int> row number => new student id, for the rows that were registered
     */
    public function importRows(array $rows, ImportReport $report): array
    {
        $this->report = $report;
        foreach ($rows as $row) {
            $this->rowValues = $row['values'];
            $this->report->totalRows++;
            $this->importRow($row['number'], $row['fields']);
        }
        $this->flush();

        return $this->createdIds;
    }

    private function importSheet(iterable $rows): void
    {
        $columns = null;
        $rowNumber = 0;

        foreach ($rows as $row) {
            /** @var Row $row */
            $rowNumber++;
            $values = array_map(fn ($cell) => $cell->getValue(), $row->getCells());

            if ($columns === null) {
                $columns = StudentSheet::mapHeaders($values);
                $this->report->headers = array_map(fn ($v) => $this->cellText($v), $values);
                $missing = array_diff(['student_code', 'name_en', 'name_kh', 'major'], $columns);
                if ($missing !== []) {
                    $labels = array_flip(StudentSheet::columns());
                    $names = implode(', ', array_map(fn ($field) => '"'.($labels[$field] ?? $field).'"', $missing));
                    $this->report->fatal = "This does not look like the student sheet: the first row has no {$names} column. "
                        .'The first row must hold the column headers (ID, Khmer Name, English Name, Majors / Skills ...). '
                        .'Download the template to see the layout.';

                    return;
                }

                continue;
            }

            $this->rowValues = array_map(fn ($v) => $this->cellText($v), $values);

            $fields = [];
            foreach ($columns as $index => $field) {
                $fields[$field] = $values[$index] ?? null;
            }

            if ($this->isBlank($fields)) {
                continue;
            }

            $this->report->totalRows++;
            $this->importRow($rowNumber, $fields);
        }

        if ($columns === null) {
            $this->report->fatal = 'The file is empty.';
        }
    }

    /** Student columns for the details printed on certificates (see StudentSheet). */
    private const CERTIFICATE_FIELDS = [
        'en_surname', 'en_given_name', 'kh_surname', 'kh_given_name',
        'place_of_birth_en', 'place_of_birth_kh', 'current_address_en', 'current_address_kh', 'academic_year',
    ];

    /**
     * Every key is always present (the bulk insert needs identical columns). The old single "place of birth" and
     * "address" columns hold one language: for a new student (not on re-import) their Khmer text fills the _kh field, anything else
     * the _en one, unless the sheet has the new columns.
     */
    private function certificateFields(array $f, bool $isNew): array
    {
        $limits = ['en_surname' => 100, 'en_given_name' => 100, 'kh_surname' => 100, 'kh_given_name' => 100,
            'place_of_birth_en' => 255, 'place_of_birth_kh' => 255, 'current_address_en' => 1000, 'current_address_kh' => 1000, 'academic_year' => 20];
        $values = [];
        foreach (self::CERTIFICATE_FIELDS as $field) {
            $values[$field] = $this->limit(CellValue::text($f[$field] ?? null), $limits[$field]);
        }

        foreach ($isNew ? ['place_of_birth' => 'place_of_birth', 'address' => 'current_address'] : [] as $old => $new) {
            $text = CellValue::text($f[$old] ?? null);
            $target = $new.($text !== null && preg_match('/\p{Khmer}/u', $text) ? '_kh' : '_en');
            if ($text !== null && $values[$target] === null) {
                $values[$target] = $this->limit($text, $limits[$target]);
            }
        }

        return $values;
    }

    private function importRow(int $rowNumber, array $f): void
    {
        $errors = [];
        $warnings = [];

        $code = CellValue::code($f['student_code'] ?? null);
        $nameKh = CellValue::text($f['name_kh'] ?? null);
        $nameEn = CellValue::text($f['name_en'] ?? null);

        foreach (['ID' => $code, 'Khmer Name' => $nameKh, 'English Name' => $nameEn] as $column => $value) {
            if ($value === null) {
                $errors[] = "{$column} is missing.";
            }
        }

        $genderRaw = CellValue::text($f['gender'] ?? null);
        $gender = $this->fixed('genders', $genderRaw);
        if ($genderRaw === null) {
            $errors[] = 'Sex is missing: write M or F.';
        } elseif ($gender === null) {
            $errors[] = "Sex \"{$genderRaw}\" is not valid: write M or F.";
        }

        // ---- Academic Setup lists ----
        $batch = $this->requiredLookup('Batches', Batch::class, $f['batch'] ?? null, 'Batch', $errors);
        $shift = $this->requiredLookup('Shifts', Shift::class, $f['shift'] ?? null, 'Shift', $errors);
        $campus = $this->requiredLookup('Campuses', Campus::class, $f['campus'] ?? null, 'Campus', $errors);
        if ($campus && ! (request()->user()?->canAccessCampus($campus->id) ?? true)) {
            $errors[] = "Campus \"{$campus->name_en}\" is not one of your campuses, so this student cannot be imported.";
        }
        $major = $this->major($f['major'] ?? null, $f['faculty'] ?? null, $batch, $errors, $warnings);
        $degree = $this->optionalLookup('Degree types', DegreeType::class, $f['degree_type'] ?? null, 'Degree Type', $errors);
        $intake = $this->optionalLookup('Intakes', Intake::class, $f['intake'] ?? null, 'Intake', $errors);
        $group = $this->optionalLookup('Groups', ClassGroup::class, $f['class_group'] ?? null, 'GROUP', $errors);

        $status = $this->option('student_status', $f['status'] ?? null, 'Status', $errors);
        $absent = $this->option('absent', $f['absent'] ?? null, 'Absent', $errors);
        $paid = $this->option('paid_from_acc', $f['paid_from_acc'] ?? null, 'PAID From ACC', $errors);
        $accountApproval = $this->option('account_approval', $f['account_approval'] ?? null, 'Account Approved', $errors);

        $label = $nameEn ?? $nameKh;
        $terms = $this->terms($f, $errors);
        $semesters = array_map(fn ($t) => "Y{$t['year_level']}S{$t['semester']}", $terms);

        // Same ID + Major + Batch earlier in this file: the same registration, so compare semester by semester.
        $combinesRow = null;
        if ($errors === [] && $code && $major && $batch) {
            $key = $this->registrationKey($code, $major->id, $batch->id);
            $seen = $this->seenInFile[$key] ?? null;
            if ($seen === null) {
                $this->seenInFile[$key] = ['row' => $rowNumber, 'semesters' => $semesters];
            } elseif ($shared = array_values(array_intersect($seen['semesters'], $semesters))) {
                $errors[] = "Duplicate: row {$seen['row']} of this file has the same ID, Major and Batch and also fills "
                    .implode(', ', $shared).'. The same semester cannot be registered twice.';
            } elseif ($semesters === []) {
                $errors[] = "Duplicate: row {$seen['row']} of this file has the same ID, Major and Batch, and this row adds no semester.";
            } else {
                $combinesRow = $seen['row'];
                $this->seenInFile[$key]['semesters'] = [...$seen['semesters'], ...$semesters];
            }
        }

        $existing = null;
        $existingId = null;
        if ($errors === []) {
            if ($combinesRow !== null) {
                $this->flush(); // the earlier row may still be waiting to be written
            }
            $existingId = $this->registeredId($code, $major->id, $batch->id);
            if (! $existingId && StudentCode::isTooShort($code)) {
                $errors[] = StudentCode::TOO_SHORT;
            } elseif ($existingId && isset($this->trashedIds[$existingId])) {
                $errors[] = StudentDuplicates::message(Student::withTrashed()->withoutGlobalScopes()->findOrFail($existingId));
            } elseif ($existingId && $this->mode === 'create') {
                $existing = Student::withTrashed()->withoutGlobalScopes()->findOrFail($existingId);
                // Already in the system (or written from an earlier row of this file): allowed only when
                // the row brings semesters the registration does not have yet.
                $have = $existing->termRecords()->get(['year_level', 'semester'])
                    ->map(fn ($t) => "Y{$t->year_level}S{$t->semester}")->all();
                $shared = array_values(array_intersect($have, $semesters));
                if ($shared !== [] || $semesters === []) {
                    $errors[] = StudentDuplicates::message($existing)
                        .($shared !== [] ? ' Semester '.implode(', ', $shared).' is already registered there.' : '');
                }
            }
        }

        if ($errors !== []) {
            $this->report->addError($rowNumber, $code, $label, $errors, $this->rowValues);

            return;
        }

        // ---- Plain values ----
        $note = collect([CellValue::text($f['note'] ?? null), CellValue::text($f['note_extra'] ?? null)])->filter();

        $maritalRaw = CellValue::text($f['marital_status'] ?? null);
        $marital = $this->fixed('marital_statuses', $maritalRaw);
        if ($maritalRaw !== null && $marital === null) {
            // The sheet sometimes holds remarks in this column: keep them in the note.
            $note->push('ស្ថានភាពគ្រួសារ: '.$maritalRaw);
        }

        $attributes = [
            'student_code' => $code,
            'batch_id' => $batch->id,
            'name_kh' => $this->limit($nameKh, 255),
            'name_en' => $this->limit($nameEn, 255),
            'gender' => $gender,
            'date_of_birth' => $this->date($f['date_of_birth'] ?? null, 'Date of Birth', $warnings)?->toDateString(),
            'degree_type_id' => $degree?->id,
            'shift_id' => $shift->id,
            'major_id' => $major->id,
            'campus_id' => $campus->id,
            'intake_id' => $intake?->id,
            'class_group_id' => $group?->id,
            'status' => $status?->code,
            'registered_at' => $this->date($f['registered_at'] ?? null, 'Date Register', $warnings)?->toDateString(),
            'nationality' => $this->limit(CellValue::text($f['nationality'] ?? null), 60),
            'phone' => $this->limit(CellValue::phone($f['phone'] ?? null), 30),
            'father_phone' => $this->limit(CellValue::phone($f['father_phone'] ?? null), 30),
            'mother_phone' => $this->limit(CellValue::phone($f['mother_phone'] ?? null), 30),
            'place_of_birth' => $this->limit(CellValue::text($f['place_of_birth'] ?? null), 255),
            'address' => CellValue::text($f['address'] ?? null),
            'occupation' => $this->limit(CellValue::text($f['occupation'] ?? null), 255),
            ...$this->certificateFields($f, $existing === null),
            'marital_status' => $marital,
            'absent_option_id' => $absent?->id,
            'paid_option_id' => $paid?->id,
            'account_approval_option_id' => $accountApproval?->id,
            'account_approved_at' => $this->date($f['account_approved_at'] ?? null, 'Account Approved date', $warnings)?->toDateString(),
            'note' => $note->isEmpty() ? null : $note->implode("\n"),
        ];

        $education = $this->previousEducation($f, $warnings);
        $transfer = $this->transfer($f, $warnings);
        $scholarship = $this->scholarship($f);

        if ($errors !== []) {
            $this->report->addError($rowNumber, $code, $label, $errors, $this->rowValues);

            return;
        }

        // ---- Save ----
        if (! $existingId) {
            // Current year / semester = the latest semester in the file, as syncCurrentPlacement() would set.
            $latest = collect($terms)->sortBy([['year_level', 'desc'], ['semester', 'desc']])->first();
            $attributes['current_year_level'] = $latest['year_level'] ?? null;
            $attributes['current_semester'] = $latest['semester'] ?? null;

            $this->pending[] = [
                'row' => $rowNumber, 'code' => $code, 'label' => $label, 'values' => $this->rowValues, 'warnings' => $warnings,
                'attributes' => $attributes, 'terms' => $terms, 'group_id' => $group?->id,
                'education' => $education, 'transfer' => $transfer, 'scholarship' => $scholarship,
            ];
            if (count($this->pending) >= self::CHUNK) {
                $this->flush();
            }

            return;
        }

        // Update mode: the registration takes the row's values. Saved in chunks like new students (see flushUpdates).
        if ($this->mode === 'update') {
            $this->pendingUpdates[] = [
                'row' => $rowNumber, 'code' => $code, 'label' => $label, 'values' => $this->rowValues, 'warnings' => $warnings,
                'id' => $existingId, 'attributes' => $attributes, 'terms' => $terms, 'group_id' => $group?->id,
                'education' => $education, 'transfer' => $transfer, 'scholarship' => $scholarship,
            ];
            if (count($this->pendingUpdates) >= self::CHUNK) {
                $this->flush();
            }

            return;
        }

        // "create" mode reaching here = same ID + Major + Batch with only new semesters: combine them into
        // the registration and leave its details as they are. Saved inside its own savepoint: if the
        // database refuses it, only this row is undone and reported, and the rest of the file still imports.
        try {
            DB::transaction(function () use ($existing, $terms, $group, $scholarship) {
                foreach ($terms as $term) {
                    $existing->termRecords()->create([...$term, 'academic_year_id' => null, 'class_group_id' => $group?->id, 'created_by' => $this->userId]);
                }
                if ($scholarship) {
                    $existing->scholarships()->updateOrCreate(
                        ['source' => $scholarship['source'], 'year_level' => $scholarship['year_level'], 'semester' => $scholarship['semester']],
                        $scholarship,
                    );
                }
            });
        } catch (Throwable $e) {
            Log::warning('Student import: row could not be saved.', ['row' => $rowNumber, 'student_code' => $code, 'error' => $e->getMessage()]);
            $this->report->addError($rowNumber, $code, $label, [$this->saveFailure($e)], $this->rowValues);

            return;
        }

        $this->report->updated++;
        array_unshift($warnings, 'Same ID, Major and Batch as '.($combinesRow ? "row {$combinesRow}" : 'a registration already in the system')
            .': semester '.implode(', ', $semesters).' added to that registration.');
        $this->report->addWarnings($rowNumber, $code, $label, $warnings);
    }

    // ---- Saving new students in chunks ------------------------------------------------------

    /**
     * Id of the registration with this ID + Major + Batch (same rule as StudentDuplicates::find), deleted
     * ones included, from one query made at the start instead of one query per row. Students this import
     * writes are added as they are saved, so a later row of the file finds them too.
     */
    private function registeredId(string $code, int $majorId, int $batchId): ?int
    {
        if ($this->registered === null) {
            $this->registered = [];
            $rows = Student::withTrashed()->withoutGlobalScopes()->where('class_only', false)->toBase()->get(['id', 'student_code', 'major_id', 'batch_id', 'deleted_at']);
            foreach ($rows as $row) {
                $this->registered[$this->registrationKey($row->student_code, $row->major_id, $row->batch_id)] = $row->id;
                if ($row->deleted_at !== null) {
                    $this->trashedIds[$row->id] = true;
                }
            }
        }

        return $this->registered[$this->registrationKey($code, $majorId, $batchId)] ?? null;
    }

    private function registrationKey(string $code, int|string $majorId, int|string $batchId): string
    {
        return $code.'|'.$majorId.'|'.$batchId;
    }

    /** Writes every waiting row: new students first, so an update of one written by this file finds it. */
    private function flush(): void
    {
        $this->flushNew();
        $this->flushUpdates();
    }

    /** Writes the waiting new students. A refused chunk is retried row by row so only the bad row fails. */
    private function flushNew(): void
    {
        if ($this->pending === []) {
            return;
        }
        $pending = $this->pending;
        $this->pending = [];

        try {
            $this->createdIds += DB::transaction(fn () => $this->insertStudents($pending));
            $saved = $pending;
        } catch (Throwable) {
            $saved = [];
            foreach ($pending as $item) {
                try {
                    $this->createdIds += DB::transaction(fn () => $this->insertStudents([$item]));
                    $saved[] = $item;
                } catch (Throwable $e) {
                    Log::warning('Student import: row could not be saved.', ['row' => $item['row'], 'student_code' => $item['code'], 'error' => $e->getMessage()]);
                    $this->report->addError($item['row'], $item['code'], $item['label'], [$this->saveFailure($e)], $item['values']);
                }
            }
        }

        foreach ($saved as $item) {
            // Saved for good: a later row of the file with the same ID + Major + Batch now finds it.
            $a = $item['attributes'];
            $this->registered[$this->registrationKey($a['student_code'], $a['major_id'], $a['batch_id'])] = $this->createdIds[$item['row']];
            $this->report->created++;
            $this->report->addWarnings($item['row'], $item['code'], $item['label'], $item['warnings']);
        }
    }

    /**
     * One INSERT per table for the whole chunk. Same rows as Student::create() + logStatusChange()
     * + the related records would write; the only difference is the activity log, which gets the
     * student's "created" entry (with every value) but not a separate entry per semester/scholarship.
     *
     * @return array<int, int> row number => new student id
     */
    private function insertStudents(array $items): array
    {
        $now = now()->toDateTimeString();
        $stamps = ['created_at' => $now, 'updated_at' => $now];
        // Dates written the way Eloquent's date casts write them, so the rows match Student::create().
        $model = new Student;
        $date = fn (?string $value) => $value === null ? null : $model->fromDateTime($value);

        DB::table('students')->insert(array_map(function ($item) use ($stamps, $date) {
            $row = [...$item['attributes'], 'created_by' => $this->userId, 'updated_by' => $this->userId, ...$stamps];
            foreach (['date_of_birth', 'registered_at', 'account_approved_at'] as $column) {
                $row[$column] = $date($row[$column]);
            }

            return $row;
        }, $items));

        // The new ids, matched back by the registration key (unique, checked above).
        $ids = [];
        $rows = DB::table('students')->where('class_only', false)->whereIn('student_code', array_unique(array_column($items, 'code')))
            ->get(['id', 'student_code', 'major_id', 'batch_id']);
        foreach ($rows as $row) {
            $ids[$this->registrationKey($row->student_code, $row->major_id, $row->batch_id)] = $row->id;
        }

        $morph = (new Student)->getMorphClass();
        $tables = [];
        $created = [];
        foreach ($items as $item) {
            $a = $item['attributes'];
            $id = $ids[$this->registrationKey($a['student_code'], $a['major_id'], $a['batch_id'])];
            $created[$item['row']] = $id;

            $tables['activity_logs'][] = [
                'subject_type' => $morph, 'subject_id' => $id, 'record_type' => 'Student', 'record_id' => $id,
                'event' => 'created', 'properties' => json_encode(['new' => ['id' => $id, ...$a]]),
                'causer_id' => auth()->id(), 'created_at' => $now,
            ];
            $tables['student_status_histories'][] = [
                'student_id' => $id, 'from_status' => null, 'to_status' => $a['status'], 'reason' => 'Imported from Excel',
                'effective_date' => $date($a['registered_at'] ?? now()->toDateString()), 'changed_by' => $this->userId, ...$stamps,
            ];
            foreach ($item['terms'] as $term) {
                $tables['student_term_records'][] = [
                    'student_id' => $id, 'academic_year_id' => null, 'year_level' => $term['year_level'], 'semester' => $term['semester'],
                    'class_group_id' => $item['group_id'], 'status' => $term['status'],
                    'registered_at' => $term['registered_at']?->toDateTimeString(), 'created_by' => $this->userId, ...$stamps,
                ];
            }
            foreach (['student_previous_educations' => 'education', 'student_transfers' => 'transfer', 'student_scholarships' => 'scholarship'] as $table => $key) {
                if ($item[$key]) {
                    $tables[$table][] = ['student_id' => $id, ...$item[$key], ...$stamps];
                }
            }
        }

        foreach ($tables as $table => $records) {
            foreach (array_chunk($records, 500) as $chunk) {
                DB::table($table)->insert($chunk);
            }
        }

        return $created;
    }

    // ---- Updating existing registrations in chunks (update mode) ----------------------------

    /**
     * Writes the waiting updates. Saving row by row made ~14 queries per student, too slow for a
     * batch file over the hosted database (the request was cut off). Now one chunk loads its students
     * with their records in a few queries and only what really changed is saved, through the models,
     * so the Change log, status history and current placement behave as before. A refused chunk is
     * retried row by row so only the bad row fails.
     */
    private function flushUpdates(): void
    {
        if ($this->pendingUpdates === []) {
            return;
        }
        $pending = $this->pendingUpdates;
        $this->pendingUpdates = [];

        try {
            DB::transaction(fn () => $this->updateStudents($pending));
            $saved = $pending;
        } catch (Throwable) {
            $saved = [];
            foreach ($pending as $item) {
                try {
                    DB::transaction(fn () => $this->updateStudents([$item]));
                    $saved[] = $item;
                } catch (Throwable $e) {
                    Log::warning('Student import: row could not be saved.', ['row' => $item['row'], 'student_code' => $item['code'], 'error' => $e->getMessage()]);
                    $this->report->addError($item['row'], $item['code'], $item['label'], [$this->saveFailure($e)], $item['values']);
                }
            }
        }

        foreach ($saved as $item) {
            $this->report->updated++;
            $this->report->addWarnings($item['row'], $item['code'], $item['label'], $item['warnings']);
        }
    }

    private function updateStudents(array $items): void
    {
        // Loaded fresh each time: after a refused chunk the retry must not see half-applied values.
        $students = Student::withTrashed()->withoutGlobalScopes()
            ->with(['termRecords', 'previousEducation', 'transfer', 'scholarships'])
            ->findMany(array_unique(array_column($items, 'id')))
            ->keyBy('id');

        foreach ($items as $item) {
            $this->updateStudent($students[$item['id']], $item);
        }
    }

    /** Same result as the row-by-row update before: the row's values replace the saved ones. */
    private function updateStudent(Student $student, array $item): void
    {
        $attributes = $item['attributes'];
        if ($attributes['note'] === null) {
            unset($attributes['note']); // never wipe staff notes on re-import
        }
        // Same for the certificate details: a sheet without these columns must not blank what staff typed.
        foreach (self::CERTIFICATE_FIELDS as $field) {
            if ($attributes[$field] === null) {
                unset($attributes[$field]);
            }
        }
        $student->fill($attributes);
        if ($student->isDirty()) {
            $oldStatus = $student->isDirty('status') ? $student->getOriginal('status') : false;
            $student->updated_by = $this->userId;
            $student->save();
            if ($oldStatus !== false) {
                $student->logStatusChange($oldStatus, 'Updated by Excel import', null, $this->userId);
            }
        }

        foreach ($item['terms'] as $term) {
            $record = $student->termRecords->first(fn ($t) => $t->academic_year_id === null
                && $t->year_level === $term['year_level'] && $t->semester === $term['semester']);
            if (! $record) {
                // created_by only on a new record: it says who first registered the semester.
                $record = $student->termRecords()->make(['academic_year_id' => null, 'created_by' => $this->userId]);
                $student->termRecords->push($record);
            }
            $values = [...$term, 'class_group_id' => $item['group_id']];
            // Export writes the register time to the minute (2026-04-23 02:41): the same minute keeps the
            // saved seconds, otherwise every re-imported semester would count as changed.
            if ($record->registered_at && $term['registered_at']
                && $record->registered_at->format('Y-m-d H:i') === $term['registered_at']->format('Y-m-d H:i')) {
                unset($values['registered_at']);
            }
            $record->fill($values);
            $this->saveIfChanged($record, $student);
        }

        foreach (['education' => 'previousEducation', 'transfer' => 'transfer'] as $key => $relation) {
            if ($item[$key]) {
                $record = $student->{$relation} ?? $student->{$relation}()->make();
                $record->fill($item[$key]);
                $this->saveIfChanged($record, $student);
                $student->setRelation($relation, $record);
            }
        }

        if ($scholarship = $item['scholarship']) {
            // Same match as updateOrCreate on source + year + semester (a blank year/semester matches only blank).
            $same = fn ($a, $b) => $a === null || $b === null ? $a === $b : (int) $a === (int) $b;
            $record = $student->scholarships->first(fn ($s) => $s->source === $scholarship['source']
                && $same($s->year_level, $scholarship['year_level']) && $same($s->semester, $scholarship['semester']));
            if (! $record) {
                $record = $student->scholarships()->make();
                $student->scholarships->push($record);
            }
            $record->fill($scholarship);
            $this->saveIfChanged($record, $student);
        }
    }

    /**
     * Saves a student's record only when it is new or changed: an unchanged save would still fire its
     * events (a semester save re-reads every semester of the student to set the current placement).
     */
    private function saveIfChanged(Model $record, Student $student): void
    {
        if ($record->exists && ! $record->isDirty()) {
            return;
        }
        $record->setRelation('student', $student); // its events use the student: no query to load it again
        $record->save();
    }

    // ---- Sections -------------------------------------------------------------------------

    /** Y1S1...Y5S2: status from the first set of columns, register date from the second. */
    private function terms(array $f, array &$errors): array
    {
        $terms = [];
        foreach (StudentSheet::terms() as $term) {
            $statusRaw = $f["term_status:{$term}"] ?? null;
            $dateRaw = $f["term_date:{$term}"] ?? null;
            if (CellValue::text($statusRaw) === null && CellValue::text($dateRaw) === null) {
                continue;
            }

            $status = $this->option('term_status', $statusRaw, $term, $errors);
            $terms[] = [
                'year_level' => (int) $term[1],
                'semester' => (int) $term[3],
                'status' => $status?->code ?? 'active',
                'registered_at' => CellValue::dateTime($dateRaw),
            ];
        }

        return $terms;
    }

    private function previousEducation(array $f, array &$warnings): ?array
    {
        $trackRaw = CellValue::text($f['track'] ?? null);
        $track = $this->fixed('high_school_tracks', $trackRaw);
        if ($trackRaw !== null && $track === null) {
            $warnings[] = "ប្រភេទថ្នាក់ \"{$trackRaw}\" is not a known stream; saved as Other.";
            $track = 'other';
        }

        $resultRaw = CellValue::text($f['exam_result'] ?? null);
        $result = $this->fixed('exam_results', $resultRaw);
        if ($resultRaw !== null && $result === null) {
            $warnings[] = "លទ្ធផលជាប់/ធ្លាក់ \"{$resultRaw}\" is not Pass or Fail; left blank.";
        }

        $yearRaw = CellValue::text($f['exam_year'] ?? null);
        $year = CellValue::integer($yearRaw);
        if ($yearRaw !== null && ($year === null || $year < 1950 || $year > 2100)) {
            $warnings[] = "ឆ្នាំ \"{$yearRaw}\" is not a valid year; left blank.";
            $year = null;
        }

        $gradeRaw = CellValue::text($f['grade'] ?? null);
        $grade = $gradeRaw === null ? null : strtoupper(preg_replace('/[^A-Za-z]/', '', $gradeRaw));
        if ($gradeRaw !== null && ! in_array($grade, config('students.exam_grades'), true)) {
            $warnings[] = "និន្ទេស \"{$gradeRaw}\" is not a known grade; left blank.";
            $grade = null;
        }

        $values = [
            'high_school' => $this->limit(CellValue::text($f['high_school'] ?? null), 255),
            'track' => $track,
            'exam_result' => $result,
            'exam_year' => $year,
            'certificate_no' => $this->limit(CellValue::text($f['certificate_no'] ?? null), 100),
            'grade' => $grade,
            'overall_score' => $this->limit(CellValue::score($f['overall_score'] ?? null), 30),
        ];

        return array_filter($values, fn ($v) => $v !== null) ? $values : null;
    }

    private function transfer(array $f, array &$warnings): ?array
    {
        $newMajorName = CellValue::text($f['transfer_new_major'] ?? null);
        $newMajor = $newMajorName ? $this->find('Majors', Major::class, $newMajorName) : null;
        if ($newMajorName && ! $newMajor) {
            $warnings[] = "ជំនាញថ្មី \"{$newMajorName}\" is not a major in Academic Setup; left blank.";
        }

        $values = [
            'from_school' => $this->limit(CellValue::text($f['transfer_from_school'] ?? null), 255),
            'old_major' => $this->limit(CellValue::text($f['transfer_old_major'] ?? null), 255),
            'new_major_id' => $newMajor?->id,
            'entry_year_level' => CellValue::ordinal($f['transfer_entry_year'] ?? null),
            'entry_semester' => CellValue::ordinal($f['transfer_entry_semester'] ?? null),
        ];

        return array_filter($values, fn ($v) => $v !== null) ? $values : null;
    }

    /** ក្រសួង / សម្តេច / សាលា hold the discount; the first filled one is the source. */
    private function scholarship(array $f): ?array
    {
        $source = null;
        $discount = null;
        foreach (['ministry' => 'scholarship_ministry', 'samdech' => 'scholarship_samdech', 'school' => 'scholarship_school'] as $key => $field) {
            $value = CellValue::discount($f[$field] ?? null);
            if ($value !== null) {
                $source = $key;
                $discount = $value;
                break;
            }
        }

        $type = CellValue::text($f['scholarship_type'] ?? null);
        if ($source === null && $type === null) {
            return null; // Year / Semester alone do not make a scholarship.
        }

        return [
            'source' => $source ?? 'school',
            'discount' => $this->limit($discount, 30),
            'scholarship_type' => $this->limit($type, 100),
            'year_level' => CellValue::ordinal($f['scholarship_year'] ?? null),
            'semester' => CellValue::ordinal($f['scholarship_semester'] ?? null),
        ];
    }

    // ---- Lookups ----------------------------------------------------------------------------

    private function major(mixed $majorRaw, mixed $facultyRaw, ?LookupModel $batch, array &$errors, array &$warnings): ?Major
    {
        $name = CellValue::text($majorRaw);
        $facultyName = CellValue::text($facultyRaw);
        if ($name === null) {
            $errors[] = 'Majors / Skills is missing.';

            return null;
        }
        $name = $this->legacyMajorName($name, $batch);

        /** @var Major|null $major */
        $major = $this->find('Majors', Major::class, $name);
        if ($major) {
            if ($facultyName) {
                $faculty = $this->find('Faculties', Faculty::class, $facultyName);
                if (! $faculty || $faculty->id !== $major->faculty_id) {
                    $warnings[] = "Major \"{$major->name_en}\" belongs to another faculty in Academic Setup; the sheet says \"{$facultyName}\".";
                }
            }

            return $major;
        }

        if (! $this->createMissing) {
            $errors[] = "Major \"{$name}\" is not in Academic Setup.";

            return null;
        }
        if ($facultyName === null) {
            $errors[] = "Major \"{$name}\" is new, so its Faculty is required.";

            return null;
        }

        $faculty = $this->find('Faculties', Faculty::class, $facultyName)
            ?? $this->create('Faculties', Faculty::class, ['name_en' => $this->limit($facultyName, 255)]);

        return $this->create('Majors', Major::class, ['name_en' => $this->limit($name, 255), 'faculty_id' => $faculty->id]);
    }

    /**
     * Some majors were renamed from B24 on, but the older batches keep the old name (config
     * students.legacy_major_names). The registrar's sheets write the new name for every batch, so it is
     * swapped here: otherwise a re-import would register the same student a second time under the new major.
     */
    private function legacyMajorName(string $name, ?LookupModel $batch): string
    {
        $config = config('students.legacy_major_names');
        $batches = array_map($this->key(...), $config['batches'] ?? []);
        if (! $batch || array_intersect([$this->key((string) $batch->code), $this->key((string) $batch->name_en)], $batches) === []) {
            return $name;
        }

        foreach ($config['names'] ?? [] as $newName => $oldName) {
            if ($this->key($newName) === $this->key($name)) {
                return $oldName;
            }
        }

        return $name;
    }

    private function requiredLookup(string $list, string $model, mixed $raw, string $column, array &$errors): ?LookupModel
    {
        if (CellValue::text($raw) === null) {
            $errors[] = "{$column} is missing.";

            return null;
        }

        return $this->optionalLookup($list, $model, $raw, $column, $errors);
    }

    private function optionalLookup(string $list, string $model, mixed $raw, string $column, array &$errors): ?LookupModel
    {
        $value = CellValue::text($raw);
        if ($value === null) {
            return null;
        }

        $found = $this->find($list, $model, $value)
            ?? ($model === Intake::class && ctype_digit($value) ? $this->find($list, $model, "Intake {$value}") : null);
        if ($found) {
            return $found;
        }

        if (! $this->createMissing) {
            $errors[] = "{$column} \"{$value}\" is not in Academic Setup.";

            return null;
        }

        $attributes = ['name_en' => $this->limit($value, 255)];
        if (in_array($model, [Batch::class, Intake::class, ClassGroup::class], true) && mb_strlen($value) <= 30) {
            $attributes['code'] = $value; // short codes such as B24, 1, A
        }
        if ($model === Intake::class && ctype_digit($value)) {
            $attributes['name_en'] = "Intake {$value}";
        }

        return $this->create($list, $model, $attributes);
    }

    /** Status / semester status / Absent / PAID From ACC option, matched by name or code. */
    private function option(string $type, mixed $raw, string $column, array &$errors): ?LookupOption
    {
        $value = CellValue::text($raw);
        if ($value === null) {
            return null;
        }

        $list = "Options:{$type}";
        if (! isset($this->index[$list])) {
            $this->buildIndex($list, LookupOption::query()->where('type', $type)->get());
        }
        $found = $this->index[$list][$this->key($value)] ?? null;
        if ($found) {
            return $found;
        }

        if (! $this->createMissing) {
            $errors[] = "{$column} \"{$value}\" is not in Academic Setup.";

            return null;
        }

        $code = Str::limit(Str::slug($value, '_'), 30, '') ?: 'option_'.(count($this->index[$list]) + 1);
        while (LookupOption::where('type', $type)->where('code', $code)->exists()) {
            $code = Str::limit($code, 26, '').'_'.random_int(10, 99);
        }

        $option = LookupOption::create(['type' => $type, 'code' => $code, 'name_en' => $this->limit($value, 255)]);
        $this->addToIndex($list, $option);
        $label = config("students.option_types.{$type}.en", $type);
        $this->report->addCreatedSetup($label, $value);

        return $option;
    }

    private function find(string $list, string $model, string $value): ?LookupModel
    {
        if (! isset($this->index[$list])) {
            $this->buildIndex($list, $model::query()->get());
        }

        return $this->index[$list][$this->key($value)] ?? null;
    }

    private function create(string $list, string $model, array $attributes): LookupModel
    {
        $item = $model::create($attributes);
        $this->addToIndex($list, $item);
        $this->report->addCreatedSetup($list, $item->name_en);

        return $item;
    }

    private function buildIndex(string $list, iterable $items): void
    {
        $this->index[$list] = [];
        foreach ($items as $item) {
            $this->addToIndex($list, $item);
        }
    }

    private function addToIndex(string $list, LookupModel $item): void
    {
        // Name matches win over code matches.
        foreach ([$item->code, $item->name_kh, $item->name_en] as $value) {
            if ($value !== null && $value !== '') {
                $this->index[$list][$this->key($value)] = $item;
            }
        }
    }

    // ---- Helpers ----------------------------------------------------------------------------

    /** A cell as the person typed it, for handing a rejected row back. */
    private function cellText(mixed $value): ?string
    {
        if ($value instanceof DateTimeInterface) {
            return $value->format($value->format('H:i:s') === '00:00:00' ? 'Y-m-d' : 'Y-m-d H:i');
        }
        if (is_bool($value)) {
            return $value ? 'TRUE' : 'FALSE';
        }
        if ($value === null || $value === '') {
            return null;
        }

        return (string) $value;
    }

    /** Plain-language reason for a row the database refused. */
    private function saveFailure(Throwable $e): string
    {
        $message = $e->getMessage();
        if ($e instanceof QueryException) {
            if (preg_match('/unique|duplicate/i', $message)) {
                return 'Could not be saved: a registration with the same ID, Status and Major already exists.';
            }
            if (preg_match('/too long|data too long|right truncated/i', $message)) {
                return 'Could not be saved: one of the values is too long for its column. Shorten long texts and try again.';
            }
            if (preg_match('/incorrect (date|datetime)|invalid datetime|out of range/i', $message)) {
                return 'Could not be saved: one of the dates or numbers is out of range. Check the date columns.';
            }

            return 'Could not be saved: the database refused this row. Check its values or ask an administrator (details are in the server log).';
        }

        return 'Could not be saved: '.Str::limit($message, 200);
    }

    /** Matches a config list (genders, tracks...) by value, English, Khmer or alias. */
    private function fixed(string $list, mixed $raw): ?string
    {
        $value = CellValue::text($raw);
        if ($value === null) {
            return null;
        }
        $key = $this->key($value);
        foreach (config("students.{$list}") as $code => $labels) {
            $names = [$code, $labels['en'], $labels['kh'], ...($labels['aliases'] ?? [])];
            foreach ($names as $name) {
                if ($this->key((string) $name) === $key) {
                    return (string) $code;
                }
            }
        }

        return null;
    }

    private function date(mixed $raw, string $column, array &$warnings): ?CarbonImmutable
    {
        $text = CellValue::text($raw);
        if ($text === null) {
            return null;
        }
        $date = CellValue::date($raw);
        if ($date === null) {
            $warnings[] = "{$column} \"{$text}\" is not a valid date; left blank.";
        }

        return $date;
    }

    private function key(string $value): string
    {
        return mb_strtolower(preg_replace('/\s+/u', ' ', trim(str_replace("\u{200B}", '', $value))));
    }

    private function limit(?string $value, int $length): ?string
    {
        return $value === null ? null : mb_substr($value, 0, $length);
    }

    private function isBlank(array $fields): bool
    {
        foreach ($fields as $field => $value) {
            if ($field !== 'row_no' && $field !== 'age' && CellValue::text($value) !== null) {
                return false;
            }
        }

        return true;
    }
}
