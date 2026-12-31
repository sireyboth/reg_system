<?php

namespace App\Services\Letters;

use App\Models\Campus;
use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\LookupOption;
use App\Services\Students\CellValue;
use App\Support\StudentCode;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * One-time (or repeatable) import of the old Google Sheet: same columns as LetterExporter. Every row keeps its
 * original number and year; a (year, number) that already exists is skipped, never overwritten. Rows with no
 * Name and no Letter are ignored. The year's counter is then raised to the highest imported number, so the next
 * letter continues after it.
 *
 * Certificate records are matched by Student ID as typed, then with its missing 00 (StudentCode). The ID text
 * printed on the old letter is kept as it was. Every letter gets its snapshot (snap_* columns) from the sheet's text; a matched record only fills blanks.
 */
class LetterImporter
{
    /** Accepted header (lower case) => field. */
    private const HEADERS = [
        'n0' => 'n0', 'n°' => 'n0', 'no.' => 'n0', '#' => 'n0',
        'number' => 'number', 'letter no' => 'number', 'letter number' => 'number',
        'name' => 'name', 'sex' => 'sex', 'gender' => 'sex',
        'id' => 'student_code', 'student id' => 'student_code',
        'batch' => 'batch', 'major' => 'major', 'ឯកទេស' => 'major_kh', 'faculty' => 'faculty',
        'letter' => 'letter', 'phone' => 'phone',
        'issue date' => 'issue_date', 'print list' => 'printed_at',
        'action' => 'action', 'remark' => 'remark', 'campus' => 'campus', 'other' => 'other',
        // The export's extra columns.
        'khmer name' => 'name_kh', 'date of birth' => 'date_of_birth', 'place of birth' => 'place_of_birth_en',
        'place of birth (kh)' => 'place_of_birth_kh', 'address' => 'current_address_en', 'address (kh)' => 'current_address_kh',
        'academic year' => 'academic_year', 'degree' => 'degree',
    ];

    /**
     * @return array{dry_run: bool, fatal: ?string, total_rows: int, created: int, skipped: int, ignored_empty: int, records_matched: int, records_unmatched: int, created_types: list<string>, counters: array<int, string>, problems: list<array{row: int, message: string}>, warnings: list<array{row: int, message: string}>}
     */
    public function import(string $path, string $extension, bool $dryRun, bool $createMissingTypes, int $userId): array
    {
        $report = [
            'dry_run' => $dryRun, 'fatal' => null, 'total_rows' => 0, 'created' => 0, 'skipped' => 0, 'ignored_empty' => 0,
            'records_matched' => 0, 'records_unmatched' => 0, 'created_types' => [], 'counters' => [], 'problems' => [], 'warnings' => [],
        ];

        try {
            $rows = $this->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }

        $headerIndex = null;
        $map = [];
        foreach ($rows as $i => $row) {
            $map = $this->mapHeaders($row);
            if (array_diff(['number', 'name', 'letter'], $map) === []) {
                $headerIndex = $i;
                break;
            }
        }
        if ($headerIndex === null) {
            return ['fatal' => 'No header row found. The file needs the columns Number, Name and Letter (the old sheet\'s columns).'] + $report;
        }

        $parsed = [];
        foreach (array_slice($rows, $headerIndex + 1, null, true) as $i => $row) {
            $values = [];
            foreach ($map as $col => $field) {
                $values[$field] = $field === 'phone' ? CellValue::phone($row[$col] ?? null)
                    : (in_array($field, ['issue_date', 'printed_at', 'date_of_birth'], true) ? ($row[$col] ?? null) : CellValue::text($row[$col] ?? null));
            }
            if (array_filter($values, fn ($v) => $v !== null && $v !== '') !== []) {
                $parsed[$i + 1] = $values;
            }
        }

        DB::beginTransaction();
        try {
            $this->importRows($parsed, $report, $createMissingTypes, $userId);
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $dryRun ? DB::rollBack() : DB::commit();

        return $report;
    }

    private function importRows(array $parsed, array &$report, bool $createTypes, int $userId): void
    {
        $tz = config('students.letters.timezone');
        $types = $this->typeIndex();
        $campuses = Campus::all()->flatMap(fn ($c) => [$this->norm($c->code) => $c->id, $this->norm($c->name_en) => $c->id])->all();
        $records = $this->recordsByCode($parsed);
        $taken = Letter::withoutGlobalScopes()->get(['year', 'number'])->mapWithKeys(fn ($l) => ["{$l->year}-{$l->number}" => true])->all();
        $maxByYear = [];
        $inserts = [];
        $nowString = now()->format('Y-m-d H:i:s');

        foreach ($parsed as $line => $v) {
            if (empty($v['name']) && empty($v['letter'])) {
                $report['ignored_empty']++;

                continue;
            }
            $report['total_rows']++;
            $skip = function (string $message) use (&$report, $line) {
                $report['skipped']++;
                $report['problems'][] = ['row' => $line, 'message' => $message];
            };
            $warn = function (string $message) use (&$report, $line) {
                $report['warnings'][] = ['row' => $line, 'message' => $message];
            };

            $issue = CellValue::date($v['issue_date'] ?? null);
            $printed = CellValue::date($v['printed_at'] ?? null);

            // "1713/26", or just "1713" with the year taken from the issue date.
            $ref = $this->parseNumber($v['number'] ?? null, $issue);
            if (! $ref) {
                $skip('The number "'.($v['number'] ?? '').'" is not like 1713/26, and the year cannot be told from the issue date.');

                continue;
            }
            [$number, $year] = $ref;
            $key = "{$year}-{$number}";
            if (isset($taken[$key])) {
                $skip('Letter '.Letter::format($number, $year).' already exists (in the register or earlier in this file).');

                continue;
            }

            [$copy, $copyOfText, $urgent, $language, $note] = $this->parseOther($v['other'] ?? null);

            // Letter type (and, for a copy, what it is a copy of).
            $type = $this->resolveType($v['letter'] ?? null, $types, $createTypes, $report);
            if ($type === false) {
                $skip('Unknown letter type "'.$v['letter'].'". Add it in Academic Setup, or tick "Create missing letter types".');

                continue;
            }
            $copyType = config('students.letters.copy_type');
            $copyOf = null;
            if ($copy) {
                $copyOf = $copyOfText ? $this->resolveType($copyOfText, $types, false, $report) : null;
                $copyOf = $copyOf ?: ($type && $type !== $copyType ? $type : null);
                $type = $copyType;
            }

            [$status, $statusWarning] = $this->parseStatus($v['action'] ?? null, $v['remark'] ?? null);
            if ($statusWarning) {
                $warn($statusWarning);
            }

            // Certificate record by Student ID; otherwise the sheet's text is kept.
            $record = $this->matchRecord($v, $records, $warn);
            $campusId = null;
            if (! empty($v['campus'])) {
                $campusId = $campuses[$this->norm($v['campus'])] ?? null;
                if (! $campusId) {
                    $warn('Campus "'.$v['campus'].'" was not found; left blank.');
                }
            }

            // Old letters belong to the month of their issue date, so the monthly export finds them.
            $createdAt = $issue ? CarbonImmutable::parse($issue->toDateString().' 12:00:00', $tz)->utc()->format('Y-m-d H:i:s') : $nowString;
            if ($record) {
                $report['records_matched']++;
            } elseif (! empty($v['student_code'])) {
                $report['records_unmatched']++;
            }

            $inserts[] = [
                'year' => $year, 'number' => $number, 'letter_type' => $type, 'copy_of_type' => $copyOf,
                'student_id' => null, 'certificate_record_id' => $record?->id,
                'recipient' => $v['name'] ?? ($record ? trim($record->en_surname.' '.$record->en_given_name) : null),
                'subject' => null, 'urgent' => $urgent, 'language' => $language, 'campus_id' => $campusId, 'note' => $note,
                'status' => $status, 'cancel_reason' => null, 'cancelled_at' => $status === 'cancelled' ? $createdAt : null,
                // Bulk insert skips the model's done_at rule: an imported Done letter was finished on its issue date.
                'done_at' => $status === 'done' && $issue ? $createdAt : null,
                'issue_date' => $issue?->toDateString(), 'printed_at' => $printed?->toDateString(),
                ...$this->snapshot($v, $record),
                'created_by' => $userId, 'updated_by' => $userId, 'created_at' => $createdAt, 'updated_at' => $createdAt,
            ];
            $taken[$key] = true;
            $maxByYear[$year] = max($maxByYear[$year] ?? 0, $number);
            $report['created']++;
        }

        foreach (array_chunk($inserts, 100) as $chunk) {
            Letter::query()->insert($chunk);
        }

        // The next number continues after the highest imported one.
        $numbering = app(LetterNumbering::class);
        foreach ($maxByYear as $year => $max) {
            $numbering->raiseTo($year, $max);
            $report['counters'][$year] = Letter::format($numbering->last($year) + 1, $year);
        }
    }

    /**
     * The details printed on the letter. The sheet's own text is what was printed, so it wins; the certificate record
     * (as it is today) only fills what the sheet left blank. Old letters need none of the required fields.
     */
    private function snapshot(array $v, ?CertificateRecord $record): array
    {
        $pick = fn (?string $sheet, mixed $record) => ($sheet !== null && $sheet !== '') ? $sheet : ($record === null || $record === '' ? null : (string) $record);
        $dob = CellValue::date($v['date_of_birth'] ?? null) ?? $record?->date_of_birth;

        return [
            'snap_sex' => $pick($v['sex'] ?? null, $record?->gender),
            'snap_student_code' => $pick($v['student_code'] ?? null, $record?->student_code),
            'snap_batch' => $pick($v['batch'] ?? null, $record?->batch),
            'snap_major' => $pick($v['major'] ?? null, $record?->major),
            'snap_major_kh' => $pick($v['major_kh'] ?? null, null),
            'snap_faculty' => $pick($v['faculty'] ?? null, null),
            'snap_phone' => $pick($v['phone'] ?? null, null),
            'snap_name_kh' => $pick($v['name_kh'] ?? null, $record ? trim($record->kh_surname.' '.$record->kh_given_name) : null),
            'snap_en_surname' => $record?->en_surname, 'snap_en_given_name' => $record?->en_given_name,
            'snap_kh_surname' => $record?->kh_surname, 'snap_kh_given_name' => $record?->kh_given_name,
            'snap_date_of_birth' => $dob?->format('Y-m-d'),
            'snap_place_of_birth_en' => $pick($v['place_of_birth_en'] ?? null, $record?->placeOfBirth()['en'] ?? null),
            'snap_place_of_birth_kh' => $pick($v['place_of_birth_kh'] ?? null, $record?->placeOfBirth()['kh'] ?? null),
            'snap_current_address_en' => $pick($v['current_address_en'] ?? null, $record?->currentAddress()['en'] ?? null),
            'snap_current_address_kh' => $pick($v['current_address_kh'] ?? null, $record?->currentAddress()['kh'] ?? null),
            'snap_academic_year' => $pick($v['academic_year'] ?? null, $record?->academic_year),
            'snap_nationality' => $record?->nationality,
            'snap_degree' => $pick($v['degree'] ?? null, $record?->degreeLabel()),
        ];
    }

    /** @return array{0: int, 1: int}|null [number, year] */
    private function parseNumber(?string $text, ?CarbonImmutable $issue): ?array
    {
        if ($text === null) {
            return null;
        }
        if (preg_match('/^(\d{1,6})\s*[\/\-]\s*(\d{2}|\d{4})$/', $text, $m)) {
            $year = (int) $m[2];

            return [(int) $m[1], $year < 100 ? 2000 + $year : $year];
        }
        if (preg_match('/^\d{1,6}$/', $text) && $issue) {
            return [(int) $text, $issue->year];
        }

        return null;
    }

    /**
     * Splits the old "Other" text: COPY -> copy, ប្រញាប់ -> urgent, KHMER / ENGLISH -> language, the rest -> note.
     * "COPY (Transcript)" (as the export writes it) also gives what the copy is of.
     *
     * @return array{0: bool, 1: ?string, 2: bool, 3: ?string, 4: ?string} [copy, copy of, urgent, language, note]
     */
    private function parseOther(?string $text): array
    {
        if ($text === null) {
            return [false, null, false, null, null];
        }

        $copyOf = null;
        if (preg_match('/COPY\s*\(([^)]*)\)/iu', $text, $m)) {
            $copyOf = trim($m[1]) ?: null;
        }
        $copy = (bool) preg_match('/COPY/iu', $text);
        $urgentWord = config('students.letters.urgent_word');
        $urgent = str_contains($text, $urgentWord);
        $language = preg_match('/KHMER/iu', $text) ? 'khmer' : (preg_match('/ENGLISH/iu', $text) ? 'english' : null);

        $rest = preg_replace(['/COPY(\s*\([^)]*\))?/iu', '/KHMER|ENGLISH/iu', '/'.preg_quote($urgentWord, '/').'/u'], '', $text);
        $pieces = array_filter(array_map('trim', preg_split('/[,;\/+&]+/u', $rest)), fn ($p) => $p !== '' && $p !== '-');
        $note = $pieces ? implode('; ', $pieces) : null;

        return [$copy, $copyOf, $urgent, $language, $note];
    }

    /** @return array{0: string, 1: ?string} [status, warning] */
    private function parseStatus(?string $action, ?string $remark): array
    {
        $a = $this->norm($action ?? '');
        if (str_contains($a, 'cancel')) {
            return ['cancelled', null];
        }
        if (str_contains($a, 'replaced')) {
            return ['replaced', null];
        }
        if (str_contains($a, 'reissue')) {
            // The request itself is not in the sheet, so nobody could approve it: keep the letter Done.
            return ['done', 'Action "'.$action.'" has no request behind it in the register; imported as Done.'];
        }
        if (str_contains($a, 'done')) {
            return ['done', null];
        }
        if (str_contains($a, 'inprogress')) {
            return ['in_progress', null];
        }
        if ($a === '') {
            return [str_contains((string) $remark, '100') ? 'done' : 'in_progress', null];
        }

        return ['in_progress', 'Action "'.$action.'" is not Done, Inprogress or Cancelled; imported as In progress.'];
    }

    /** @return string|false|null code; null when the cell is blank; false when unknown and not created. */
    private function resolveType(?string $text, array &$types, bool $create, array &$report): string|false|null
    {
        if ($text === null) {
            return null;
        }
        $key = $this->norm($text);
        if (isset($types[$key])) {
            return $types[$key];
        }
        if (! $create) {
            return false;
        }

        $base = trim(preg_replace('/[^a-z0-9]+/', '_', strtolower($text)), '_') ?: 'type';
        $code = substr($base, 0, 30);
        for ($i = 2; LookupOption::where('type', 'letter_type')->where('code', $code)->exists(); $i++) {
            $code = substr($base, 0, 26).'_'.$i;
        }
        LookupOption::create(['type' => 'letter_type', 'code' => $code, 'name_en' => $text, 'sort_order' => 100 + count($report['created_types'])]);
        $types[$key] = $code;
        $report['created_types'][] = $text;

        return $code;
    }

    /** normalized name / code => code (inactive types too). */
    private function typeIndex(): array
    {
        $index = [];
        foreach (LookupOption::where('type', 'letter_type')->get() as $o) {
            $index[$this->norm($o->code)] = $o->code;
            $index[$this->norm($o->name_en)] = $o->code;
        }

        return $index;
    }

    /** @return Collection<string, CertificateRecord> student_code => record (Student ID is unique among records) */
    private function recordsByCode(array $parsed): Collection
    {
        $codes = collect($parsed)->pluck('student_code')->filter()
            ->flatMap(fn ($code) => [$code, StudentCode::normalize($code)])->uniqueStrict()->values();
        $found = collect();
        foreach ($codes->chunk(500) as $chunk) {
            $found = $found->concat(CertificateRecord::query()->whereIn('student_code', $chunk->all())->get());
        }

        return $found->keyBy('student_code');
    }

    /** By Student ID as typed, then with its missing 00. No ID, or an ID with no record: the sheet's text is kept. */
    private function matchRecord(array $v, Collection $records, callable $warn): ?CertificateRecord
    {
        $code = $v['student_code'] ?? null;
        if ($code === null) {
            return null;
        }
        $record = $records->get($code) ?? $records->get(StudentCode::normalize($code));
        if (! $record) {
            $warn("ID {$code} matches no certificate record; the name is kept as text.");
        }

        return $record;
    }

    private function norm(?string $s): string
    {
        return preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower((string) $s));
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
