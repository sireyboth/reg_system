<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Student;
use App\Services\Exams\LecturerImporter;
use App\Services\Students\CellValue;
use Throwable;

/**
 * Puts the students of an Excel list on a class list. Only the student ID is read: names come from the main
 * student list, so a file never makes or changes a student. IDs must match exactly; when only the leading
 * zeros differ (0022909 / 22909) the row is reported, never guessed.
 */
class ClassStudentImporter
{
    private const ID_HEADERS = ['id', 'student id', 'studentid', 'student code', 'អត្តលេខ', 'អត្តលេខនិស្សិត'];

    private const MAX_ROWS = 2000;

    public function __construct(private LecturerImporter $files, private ClassRoster $roster) {}

    /** @return array{dry_run: bool, fatal: ?string, total: int, added: int, already: int, students: list<array>, problems: list<array{row: int, message: string}>} */
    public function import(AttendanceClass $class, string $path, string $extension, bool $dryRun): array
    {
        $report = ['dry_run' => $dryRun, 'fatal' => null, 'total' => 0, 'added' => 0, 'already' => 0, 'students' => [], 'problems' => []];
        try {
            $rows = $this->files->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }
        [$header, $column] = $this->idColumn($rows);
        if ($column === null) {
            return ['fatal' => 'No "Student ID" column was found. Write "Student ID" (or "ID") above the IDs.'] + $report;
        }

        $codes = []; // row number => ID
        foreach (array_slice($rows, $header + 1, null, true) as $i => $row) {
            $code = CellValue::code($row[$column] ?? null);
            if ($code === null) {
                continue;
            }
            $report['total']++;
            if (($first = array_search(mb_strtolower($code), $codes, true)) !== false) {
                $report['problems'][] = ['row' => $i + 1, 'message' => "{$code} is already in row {$first}."];

                continue;
            }
            $codes[$i + 1] = mb_strtolower($code);
        }
        if ($codes === []) {
            return ['fatal' => 'The file has no student IDs.'] + $report;
        }
        if (count($codes) > self::MAX_ROWS) {
            return ['fatal' => 'The file has more than '.self::MAX_ROWS.' students. Upload the list of one class.'] + $report;
        }

        $found = $this->find($class, $codes);
        $listed = $class->students()->withTrashed()->pluck('student_code')->mapWithKeys(fn ($c) => [mb_strtolower($c) => true]);
        $active = Student::query()->whereIn('id', $found->pluck('id'))->filter(['term_status' => 'active_group'])->pluck('id')->flip();
        $add = collect();
        foreach ($codes as $row => $code) {
            $student = $found[$code] ?? null;
            if (! $student) {
                $report['problems'][] = ['row' => $row, 'message' => $this->notFound($code)];
            } elseif (isset($listed[$code])) {
                $report['already']++;
            } else {
                $add->push($student);
                if (! isset($active[$student->id])) {
                    $report['problems'][] = ['row' => $row, 'message' => "{$student->student_code} {$student->name_en} is not Active this semester. The student is still added."];
                }
            }
        }

        $report['students'] = $add->map(fn (Student $s) => [
            'id' => $s->id, 'student_code' => $s->student_code, 'name_en' => $s->name_en, 'name_kh' => $s->name_kh,
            'major' => $s->major?->code ?: $s->major?->name_en, 'batch' => $s->batch?->code ?: $s->batch?->name_en,
        ])->all();
        $report['added'] = $dryRun || $add->isEmpty() ? $add->count() : $this->roster->addByHand($class, $add);

        return $report;
    }

    /** The registration of each ID: the one in the class's batch, otherwise the newest. The campus limit applies. */
    private function find(AttendanceClass $class, array $codes)
    {
        return collect($codes)->chunk(500)
            ->flatMap(fn ($chunk) => Student::query()->with(['major:id,code,name_en', 'batch:id,code,name_en'])
                ->whereRaw('lower(student_code) in ('.implode(',', array_fill(0, $chunk->count(), '?')).')', $chunk->values()->all())
                ->get(['id', 'student_code', 'name_en', 'name_kh', 'major_id', 'batch_id']))
            ->sortBy([fn ($a, $b) => [$a->batch_id === $class->batch_id, $a->id] <=> [$b->batch_id === $class->batch_id, $b->id]])
            ->keyBy(fn ($s) => mb_strtolower($s->student_code)); // the last one of an ID wins
    }

    private function notFound(string $code): string
    {
        $short = ltrim($code, '0');
        $near = ctype_digit($code) && $short !== ''
            ? Student::query()->whereIn('student_code', array_unique([$short, str_pad($short, 7, '0', STR_PAD_LEFT)]))->value('student_code')
            : null;

        return $near ? "{$code} was not found. Did you mean {$near}?" : "{$code} was not found in the student list.";
    }

    /** @return array{0: int, 1: ?int} header row index, column index */
    private function idColumn(array $rows): array
    {
        foreach (array_slice($rows, 0, 20, true) as $i => $row) {
            foreach ($row as $column => $value) {
                if (in_array(mb_strtolower((string) CellValue::text($value)), self::ID_HEADERS, true)) {
                    return [$i, $column];
                }
            }
        }

        return [0, null];
    }
}
