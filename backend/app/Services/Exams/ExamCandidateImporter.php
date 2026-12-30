<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamImport;
use App\Models\Exam\ExamNameAlias;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\Lecturer;
use App\Services\Students\CellValue;
use Illuminate\Support\Facades\DB;
use OpenSpout\Reader\CSV\Reader as CsvReader;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Throwable;

/**
 * Imports the exam student file (one row per student x subject):
 * N.O, Full Name, Student ID, Phone Number, Major, Subject, Lecturer, Batch.
 *
 * Run it with $dryRun = true for the review screen, then again with the registrar's choices for
 * names the system does not know ($mappings: "lecturer|<name>" or "subject|<name>" => id or "new").
 * Nothing is linked to the students table. Every imported subject starts as unpaid.
 */
class ExamCandidateImporter
{
    private const HEADERS = [
        'full_name' => ['full name', 'name', 'student name', 'ឈ្មោះ', 'ឈ្មោះនិស្សិត', 'គោត្តនាម និងនាម', 'នាមត្រកូល និងនាមខ្លួន'],
        'student_code' => ['student id', 'id', 'student code', 'អត្តលេខ', 'អត្តលេខនិស្សិត'],
        'phone' => ['phone number', 'phone', 'tel', 'telephone', 'លេខទូរស័ព្ទ'],
        'major' => ['major', 'majors / skills', 'skill', 'ជំនាញ', 'មុខជំនាញ'],
        'subject' => ['subject', 'subjects', 'course', 'ឈ្មោះវិញ្ញាសា', 'វិញ្ញាសា', 'មុខវិជ្ជា'],
        'lecturer' => ['lecturer', 'lecturer name', 'teacher', 'ឈ្មោះសាស្ត្រាចារ្យ', 'សាស្ត្រាចារ្យ'],
        'batch' => ['batch', 'class', 'ជំនាន់', 'generation'],
    ];

    /** Titles ignored when guessing which known lecturer a name means. */
    private const TITLES = '/^(dr|mr|mrs|ms|miss|prof|professor|lecturer|teacher|លោកស្រី|លោកគ្រូ|អ្នកគ្រូ|លោក|បណ្ឌិត|សាស្ត្រាចារ្យ)\.?\s+/u';

    private const DETAILS_LIMIT = 500;

    /** @var array{lecturer: array<string, int>, subject: array<string, int>} normalised name => id */
    private array $known = ['lecturer' => [], 'subject' => []];

    /** @var array{lecturer: array<int, string>, subject: array<int, string>} id => display name */
    private array $names = ['lecturer' => [], 'subject' => []];

    /** @var array<string, string> "kind|normalised name" => the text as written, for names not yet known */
    private array $unknownTexts = [];

    /** @var array<string, string> unknown key => "as:<other unknown key>" suggested by default */
    private array $sameAsDefault = [];

    public function import(ExamPeriod $period, string $path, string $extension, string $fileName, bool $dryRun, array $mappings = [], ?int $userId = null): array
    {
        $report = [
            'dry_run' => $dryRun, 'fatal' => null, 'file_name' => $fileName,
            'total_rows' => 0, 'ready' => 0, 'already_imported' => 0, 'errors' => 0,
            'students' => 0, 'new_students' => 0, 'new_subjects' => 0, 'new_lecturers' => 0,
            'unknown' => [], 'problems' => [], 'details_limit' => self::DETAILS_LIMIT,
        ];

        try {
            $rows = $this->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }

        [$headerIndex, $map] = $this->findHeader($rows);
        if ($headerIndex === null) {
            return ['fatal' => 'No header row found. The file needs at least the columns "Student ID" and "Subject".'] + $report;
        }

        // Parse every row first so unknown names can be listed with their row counts.
        $parsed = [];
        foreach (array_slice($rows, $headerIndex + 1, null, true) as $i => $row) {
            $values = [];
            foreach ($map as $col => $field) {
                $values[$field] = match ($field) {
                    'phone' => $this->phone($row[$col] ?? null),
                    'student_code' => CellValue::code($row[$col] ?? null),
                    default => CellValue::text($row[$col] ?? null),
                };
            }
            if (array_filter($values) === []) {
                continue;
            }
            $parsed[] = ['line' => $i + 1] + $values + array_fill_keys(array_keys(self::HEADERS), null);
        }
        $report['total_rows'] = count($parsed);

        $this->loadKnown();
        $report['unknown'] = $this->unknownNames($parsed, $mappings);

        DB::beginTransaction();
        try {
            $this->apply($period, $parsed, $report, $mappings, $fileName, $userId);
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $dryRun ? DB::rollBack() : DB::commit();

        return $report;
    }

    private function apply(ExamPeriod $period, array $rows, array &$report, array $mappings, string $fileName, ?int $userId): void
    {
        $import = ExamImport::create(['exam_period_id' => $period->id, 'file_name' => $fileName, 'created_by' => $userId]);

        $resolved = ['lecturer' => [], 'subject' => []];
        $resolve = function (string $kind, ?string $text) use (&$resolved, &$report, &$resolve, $mappings): ?int {
            if ($text === null) {
                return null;
            }
            $key = ExamNameAlias::normalise($text);
            if (isset($resolved[$kind][$key])) {
                return $resolved[$kind][$key];
            }
            if (isset($this->known[$kind][$key])) {
                return $resolved[$kind][$key] = $this->known[$kind][$key];
            }

            $choice = $mappings["{$kind}|{$key}"] ?? ($this->suggest($kind, $text)['id'] ?? $this->sameAsDefault["{$kind}|{$key}"] ?? 'new');

            // "Same as" another new name in this file: use (or create) that one.
            if (is_string($choice) && str_starts_with($choice, 'as:')) {
                [$targetKind, $targetKey] = explode('|', substr($choice, 3), 2) + [1 => ''];
                $targetText = $this->unknownTexts[$targetKind.'|'.$targetKey] ?? null;
                $targetChoice = $mappings[$targetKind.'|'.$targetKey] ?? 'new';
                if ($targetKind === $kind && $targetText !== null && $targetKey !== $key && ! str_starts_with((string) $targetChoice, 'as:')) {
                    $id = $resolve($kind, $targetText);
                    ExamNameAlias::updateOrCreate(['kind' => $kind, 'alias' => $key], ['target_id' => $id]);

                    return $resolved[$kind][$key] = $id;
                }
                $choice = 'new';
            }

            $id = $choice !== 'new' ? (int) $choice : null;
            $exists = $id && ($kind === 'lecturer' ? Lecturer::whereKey($id)->exists() : ExamSubject::whereKey($id)->exists());

            if ($exists) {
                // Remember the spelling so the next import links it without asking.
                ExamNameAlias::updateOrCreate(['kind' => $kind, 'alias' => $key], ['target_id' => $id]);
            } else {
                $id = $kind === 'lecturer'
                    ? Lecturer::create(['name_en' => $text])->id
                    : ExamSubject::create(['name_en' => $text])->id;
                $report[$kind === 'lecturer' ? 'new_lecturers' : 'new_subjects']++;
            }

            return $resolved[$kind][$key] = $id;
        };

        $candidates = ExamCandidate::where('exam_period_id', $period->id)->get()->keyBy('student_code');
        $existingPairs = ExamRegistration::where('exam_period_id', $period->id)
            ->get(['exam_candidate_id', 'exam_subject_id'])
            ->mapWithKeys(fn ($r) => ["{$r->exam_candidate_id}|{$r->exam_subject_id}" => true])->all();
        $seenInFile = [];
        $studentsInFile = [];

        foreach ($rows as $row) {
            $problem = fn (string $kind, string $message) => $this->addProblem($report, $row, $kind, $message);

            if (! $row['student_code']) {
                $report['errors']++;
                $problem('error', 'Student ID is empty.');

                continue;
            }
            if (! $row['subject']) {
                $report['errors']++;
                $problem('error', 'Subject is empty.');

                continue;
            }

            $pair = mb_strtolower($row['student_code']).'|'.ExamNameAlias::normalise($row['subject']);
            if (isset($seenInFile[$pair])) {
                $report['errors']++;
                $problem('error', "Same student and subject is already on row {$seenInFile[$pair]}.");

                continue;
            }
            $seenInFile[$pair] = $row['line'];

            $candidate = $candidates->get($row['student_code']);
            if (! $candidate) {
                if (! $row['full_name']) {
                    $report['errors']++;
                    $problem('error', 'Full name is empty.');

                    continue;
                }
                $candidate = ExamCandidate::create([
                    'exam_period_id' => $period->id,
                    'student_code' => $row['student_code'],
                    'full_name' => $row['full_name'],
                    'phone' => $row['phone'],
                    'major' => $row['major'],
                    'batch' => $row['batch'],
                ]);
                $candidates->put($row['student_code'], $candidate);
                $report['new_students']++;
            } else {
                // Fill in details the earlier rows or import left blank; never overwrite.
                $fill = array_filter(['phone' => $row['phone'], 'major' => $row['major'], 'batch' => $row['batch']],
                    fn ($v, $k) => $v !== null && $candidate->{$k} === null, ARRAY_FILTER_USE_BOTH);
                if ($fill) {
                    $candidate->update($fill);
                }
            }

            $subjectId = $resolve('subject', $row['subject']);
            $lecturerId = $resolve('lecturer', $row['lecturer']);

            if (isset($existingPairs["{$candidate->id}|{$subjectId}"])) {
                $report['already_imported']++;
                $problem('skip', 'Already imported earlier.');

                continue;
            }

            ExamRegistration::create([
                'exam_period_id' => $period->id,
                'exam_candidate_id' => $candidate->id,
                'exam_subject_id' => $subjectId,
                'lecturer_id' => $lecturerId,
                'exam_import_id' => $import->id,
                'is_paid' => false,
            ]);
            $existingPairs["{$candidate->id}|{$subjectId}"] = true;
            $studentsInFile[$candidate->id] = true;
            $report['ready']++;

            if (! $row['lecturer']) {
                $problem('warning', 'No lecturer given. The roster will show this subject without a lecturer.');
            }
        }

        $report['students'] = count($studentsInFile);
        $import->update([
            'total_rows' => $report['total_rows'],
            'imported_rows' => $report['ready'],
            'skipped_rows' => $report['total_rows'] - $report['ready'],
        ]);
    }

    private function addProblem(array &$report, array $row, string $kind, string $message): void
    {
        if (count($report['problems']) >= self::DETAILS_LIMIT) {
            return;
        }
        $report['problems'][] = [
            'row' => $row['line'],
            'kind' => $kind,
            'message' => $message,
            'student_code' => $row['student_code'],
            'full_name' => $row['full_name'],
            'phone' => $row['phone'],
            'major' => $row['major'],
            'subject' => $row['subject'],
            'lecturer' => $row['lecturer'],
            'batch' => $row['batch'],
        ];
    }

    /** Lecturer / subject names in the file that match no record or remembered spelling. */
    private function unknownNames(array $rows, array $mappings): array
    {
        $found = [];
        foreach ($rows as $row) {
            foreach (['subject', 'lecturer'] as $kind) {
                $text = $row[$kind];
                if ($text === null || ! $row['student_code']) {
                    continue;
                }
                $key = ExamNameAlias::normalise($text);
                if (isset($this->known[$kind][$key])) {
                    continue;
                }
                $found["{$kind}|{$key}"] ??= ['key' => "{$kind}|{$key}", 'kind' => $kind, 'text' => $text, 'rows' => 0];
                $found["{$kind}|{$key}"]['rows']++;
            }
        }

        foreach ($found as $key => $u) {
            $this->unknownTexts[$key] = $u['text'];
        }

        // Two new spellings of the same name in one file ("Business English II" / "Bus. English II"):
        // suggest that the less used one is the same as the more used one.
        foreach ($found as $key => $u) {
            if ($this->suggest($u['kind'], $u['text'])) {
                continue;
            }
            foreach ($found as $otherKey => $other) {
                if ($otherKey !== $key && $other['kind'] === $u['kind'] && $this->similar($u['text'], $other['text'], fuzzy: $u['kind'] === 'subject')
                    && ($other['rows'] > $u['rows'] || ($other['rows'] === $u['rows'] && mb_strlen($other['text']) > mb_strlen($u['text'])))) {
                    $this->sameAsDefault[$key] = 'as:'.$otherKey;
                    break;
                }
            }
        }

        return array_values(array_map(function (array $u) use ($mappings) {
            $suggestion = $this->suggest($u['kind'], $u['text']);
            $choice = $mappings[$u['key']] ?? ($suggestion['id'] ?? $this->sameAsDefault[$u['key']] ?? 'new');
            $sameAs = is_string($choice) && str_starts_with($choice, 'as:') ? $this->unknownTexts[substr($choice, 3)] ?? null : null;

            return $u + [
                'suggestion' => $suggestion,
                'same_as' => $sameAs,
                'choice' => $choice === 'new' || $sameAs !== null ? $choice : (int) $choice,
            ];
        }, $found));
    }

    /**
     * Same name apart from titles, punctuation and abbreviations ("Dr. Sok Dara" / "Sok Dara",
     * "Bus. English II" / "Business English II"). $fuzzy also accepts spellings that are 90% alike.
     */
    private function similar(string $a, string $b, bool $fuzzy = true): bool
    {
        $a = preg_replace(self::TITLES, '', ExamNameAlias::normalise($a));
        $b = preg_replace(self::TITLES, '', ExamNameAlias::normalise($b));
        if ($a === $b) {
            return true;
        }

        // Word by word, where an abbreviation matches the word it shortens ("Bus." = "Business").
        $wordsA = preg_split('/\s+/u', str_replace('.', ' ', $a), -1, PREG_SPLIT_NO_EMPTY);
        $wordsB = preg_split('/\s+/u', str_replace('.', ' ', $b), -1, PREG_SPLIT_NO_EMPTY);
        if (count($wordsA) === count($wordsB)) {
            $same = true;
            foreach ($wordsA as $i => $w) {
                $v = $wordsB[$i];
                $short = mb_strlen($w) <= mb_strlen($v) ? $w : $v;
                $long = $short === $w ? $v : $w;
                if ($w !== $v && ! (mb_strlen($short) >= 3 && str_starts_with($long, $short))) {
                    $same = false;
                    break;
                }
            }
            if ($same) {
                return true;
            }
        }

        if (! $fuzzy) {
            return false;
        }
        similar_text($a, $b, $percent);

        return $percent >= 90;
    }

    /**
     * The known record a new name most likely means. Exact matches (ignoring titles and
     * abbreviations) come first. Spelling-alike matches are only offered for subjects: two
     * lecturers can easily have names that look alike ("Chan Sophea" / "Chan Socheat").
     */
    private function suggest(string $kind, string $text): ?array
    {
        foreach ($this->known[$kind] as $name => $id) {
            if ($this->similar($text, $name, fuzzy: false)) {
                return ['id' => $id, 'name' => $this->names[$kind][$id]];
            }
        }
        if ($kind !== 'subject') {
            return null;
        }

        $needle = ExamNameAlias::normalise($text);
        $best = null;
        $bestScore = 0;
        foreach ($this->known[$kind] as $name => $id) {
            similar_text($needle, $name, $percent);
            if ($percent > $bestScore) {
                $bestScore = $percent;
                $best = $id;
            }
        }

        return $best !== null && $bestScore >= 90 ? ['id' => $best, 'name' => $this->names[$kind][$best]] : null;
    }

    private function loadKnown(): void
    {
        foreach (Lecturer::all(['id', 'name_en', 'name_kh']) as $l) {
            $this->names['lecturer'][$l->id] = $l->name_en;
            foreach ([$l->name_en, $l->name_kh] as $n) {
                if ($n) {
                    $this->known['lecturer'][ExamNameAlias::normalise($n)] = $l->id;
                }
            }
        }
        foreach (ExamSubject::all(['id', 'name_en', 'name_kh']) as $s) {
            $this->names['subject'][$s->id] = $s->name_en;
            foreach ([$s->name_en, $s->name_kh] as $n) {
                if ($n) {
                    $this->known['subject'][ExamNameAlias::normalise($n)] = $s->id;
                }
            }
        }
        foreach (ExamNameAlias::all() as $alias) {
            if (isset($this->names[$alias->kind][$alias->target_id])) {
                $this->known[$alias->kind][$alias->alias] = $alias->target_id;
            }
        }
    }

    /** @return array{0: ?int, 1: array<int, string>} */
    private function findHeader(array $rows): array
    {
        foreach (array_slice($rows, 0, 20, true) as $i => $row) {
            $map = [];
            foreach ($row as $col => $value) {
                $text = mb_strtolower(trim((string) CellValue::text($value)));
                foreach (self::HEADERS as $field => $names) {
                    if (in_array($text, $names, true) && ! in_array($field, $map, true)) {
                        $map[$col] = $field;
                    }
                }
            }
            if (in_array('student_code', $map, true) && in_array('subject', $map, true)) {
                return [$i, $map];
            }
        }

        return [null, []];
    }

    private function phone(mixed $value): ?string
    {
        $phone = CellValue::phone($value);

        return $phone !== null && preg_match('/^[1-9]\d{7,8}$/', $phone) ? '0'.$phone : $phone;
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
