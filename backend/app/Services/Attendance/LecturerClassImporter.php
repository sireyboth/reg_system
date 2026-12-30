<?php

namespace App\Services\Attendance;

use App\Services\Exports\ExcelFormat;
use App\Models\Attendance\AttendanceClass;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Services\Exams\LecturerImporter;
use App\Services\Students\CellValue;
use DateTimeInterface;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;
use Throwable;

/**
 * The lecturer list for a term: one row per subject a lecturer teaches. Makes or updates the lecturer (by ID)
 * with a sign-in account, and the class of each row with its student list. A row without a subject only adds
 * the lecturer. Importing the same file again updates; it never makes a second copy of a class.
 */
class LecturerClassImporter
{
    /** Accepted header (lower case) => field. */
    private const HEADERS = [
        'id' => 'code', 'lecturer id' => 'code', 'code' => 'code', 'អត្តលេខ' => 'code',
        'name' => 'name_en', 'english name' => 'name_en', 'lecturer' => 'name_en', 'lecturer name' => 'name_en',
        'khmer name' => 'name_kh', 'ឈ្មោះ' => 'name_kh', 'phone' => 'phone', 'phone number' => 'phone', 'contact' => 'phone', 'contact #' => 'phone', 'contact#' => 'phone', 'contact number' => 'phone', 'លេខទូរស័ព្ទ' => 'phone',
        'faculty' => 'faculty', 'major' => 'major', 'majors' => 'major', 'subject' => 'subject', 'subjects' => 'subject',
        'campus' => 'campus', 'batch' => 'batch', 'year' => 'year', 'semester' => 'semester', 'shift' => 'shift', 'teaching shift' => 'shift',
        'day' => 'days', 'days' => 'days', 'date' => 'days', 'teaching date' => 'days', 'teaching day' => 'days', 'teaching days' => 'days', 'time' => 'time', 'teaching hours' => 'time', 'teaching time' => 'time', 'start' => 'start', 'end' => 'end', 'room' => 'room', 'room number' => 'room', 'room no' => 'room',
    ];

    private const TEMPLATE = ['ID', 'Lecturer Name', 'Khmer Name', 'Contact #', 'Teaching Date', 'Teaching Shift', 'Teaching Hours', 'Room Number', 'Batch', 'Year', 'Semester', 'Campus', 'Faculty', 'Major', 'Subject'];

    private const DAYS = ['mon' => 1, 'tue' => 2, 'wed' => 3, 'thu' => 4, 'fri' => 5, 'sat' => 6, 'sun' => 7];

    private const ROMAN = ['I' => 1, 'II' => 2, 'III' => 3, 'IV' => 4, 'V' => 5];

    /** @var array<string, Collection<int, Model>> */
    private array $lists = [];

    public function __construct(private LecturerImporter $files, private LecturerAccounts $accounts, private ClassRoster $roster, private AcademicCalendar $calendar) {}

    /**
     * @param  array{starts_on: ?string, ends_on: ?string, academic_year_id: ?int}  $term  no dates: those of the academic calendar
     * @param  list<int>|null  $campusIds  campuses the signed-in user is limited to
     */
    public function import(string $path, string $extension, array $term, int $userId, ?array $campusIds, bool $dryRun): array
    {
        $report = ['dry_run' => $dryRun, 'fatal' => null, 'total_rows' => 0, 'lecturers_created' => 0, 'lecturers_updated' => 0, 'accounts_created' => 0, 'classes_created' => 0, 'classes_updated' => 0, 'problems' => []];
        try {
            $rows = $this->files->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }

        $header = null;
        $map = [];
        foreach ($rows as $i => $row) {
            $map = $this->mapHeaders($row);
            if (in_array('code', $map, true) && in_array('name_en', $map, true)) {
                $header = $i;
                break;
            }
        }
        if ($header === null) {
            return ['fatal' => 'No header row found. The file needs at least the columns "ID" and "Name". Download the template to see every column.'] + $report;
        }

        $this->lists = [
            'campus' => Campus::query()->active()->when($campusIds !== null, fn ($q) => $q->whereIn('id', $campusIds))->get(),
            'batch' => Batch::query()->get(),
            'shift' => Shift::query()->active()->get(),
            'faculty' => Faculty::query()->get(),
            'major' => Major::query()->active()->get(),
        ];

        $this->calendar = $this->calendar->preloaded();

        DB::beginTransaction();
        try {
            $lecturers = [];
            foreach (array_slice($rows, $header + 1, null, true) as $i => $row) {
                $values = [];
                foreach ($map as $col => $field) {
                    $raw = $row[$col] ?? null;
                    $values[$field] = match (true) {
                        $field === 'phone' => $this->files->phone($raw),
                        in_array($field, ['start', 'end', 'time'], true) && $raw instanceof DateTimeInterface => $raw->format('H:i'),
                        default => CellValue::text($raw),
                    };
                }
                if (array_filter($values, fn ($v) => $v !== null) === []) {
                    continue;
                }
                $report['total_rows']++;
                $problem = function (string $message) use (&$report, $i): void {
                    $report['problems'][] = ['row' => $i + 1, 'message' => $message];
                };

                $code = $values['code'] ?? null;
                if (! $code) {
                    $problem('Lecturer ID is empty. Row skipped.');

                    continue;
                }
                $key = mb_strtolower($code);
                $lecturers[$key] ??= $this->lecturer($code, $values, $report);
                if (! $lecturers[$key]) {
                    $problem("Lecturer {$code} has no name. Row skipped.");
                    unset($lecturers[$key]);

                    continue;
                }
                if (! ($values['subject'] ?? null)) {
                    continue;
                }
                $class = $this->classData($values, $term);
                if (is_string($class)) {
                    $problem("{$code}, {$values['subject']}: {$class} The lecturer is saved, the class is not.");

                    continue;
                }
                $this->saveClass($lecturers[$key], $class, $userId, $report);
            }
            $dryRun ? DB::rollBack() : DB::commit();
        } catch (Throwable $e) {
            DB::rollBack();
            throw $e;
        }

        return $report;
    }

    public function template(string $path): void
    {
        $writer = new Writer;
        $writer->openToFile($path);
        $writer->addRow(ExcelFormat::valueRow(self::TEMPLATE, (new Style)->setFontBold()->setBackgroundColor('EDEDED')));
        $faculty = 'Faculty of Arts, Humanities and Languages';
        foreach ([
            ['L001', 'SOK DARA', 'សុខ ដារ៉ា', '012345678', 'MON', 'Evening', '5:30 - 8:30 PM', '203', 'B24', 1, 1, 'Toul Kork', $faculty, 'TESOL + COMM', 'Reading Skill 1'],
            ['L001', 'SOK DARA', 'សុខ ដារ៉ា', '012345678', 'TUE', 'Evening', '5:30 - 8:30 PM', '204', 'B24', 1, 1, 'Toul Kork', $faculty, 'TESOL', 'Writing Skill 1'],
            ['L002', 'CHAN SREYNEANG', 'ចាន់ ស្រីនាង', '098765432', 'SAT', 'Weekend', '8:00 - 11:00 AM', '105', 'B23', 2, 1, 'Toul Kork', $faculty, 'COMM', 'Public Speaking'],
        ] as $row) {
            $writer->addRow(ExcelFormat::valueRow($row));
        }
        $writer->close();
    }

    private function lecturer(string $code, array $values, array &$report): ?Lecturer
    {
        $lecturer = Lecturer::query()->whereRaw('lower(code) = ?', [mb_strtolower($code)])->first();
        $attributes = array_filter(['name_en' => $values['name_en'] ?? null, 'name_kh' => $values['name_kh'] ?? null, 'phone' => $values['phone'] ?? null], fn ($v) => $v !== null);
        if ($lecturer) {
            $lecturer->update($attributes);
            $report['lecturers_updated']++;
        } elseif (isset($attributes['name_en'])) {
            $lecturer = Lecturer::create(['code' => $code, 'is_active' => true] + $attributes);
            $report['lecturers_created']++;
        } else {
            return null;
        }
        if ($this->accounts->create($lecturer)) {
            $report['accounts_created']++;
        }

        return $lecturer;
    }

    /** The class of a row, or what is wrong with it. */
    private function classData(array $v, array $term): array|string
    {
        foreach (['batch' => 'Batch', 'shift' => 'Shift', 'year' => 'Year', 'semester' => 'Semester', 'days' => 'Day'] as $field => $label) {
            if (! ($v[$field] ?? null)) {
                return "{$label} is empty.";
            }
        }
        $campuses = $this->lists['campus'];
        $campus = ($v['campus'] ?? null) ? $this->match('campus', $v['campus']) : ($campuses->count() === 1 ? $campuses->first() : null);
        if (! $campus) {
            return ($v['campus'] ?? null) ? "Campus \"{$v['campus']}\" was not found." : 'Campus is empty.';
        }
        $batch = $this->match('batch', $v['batch']) ?? $this->match('batch', 'B'.preg_replace('/\D/', '', $v['batch'])) ?? $this->match('batch', 'Batch '.preg_replace('/\D/', '', $v['batch']));
        if (! $batch) {
            return "Batch \"{$v['batch']}\" was not found.";
        }
        $shift = $this->match('shift', $v['shift']);
        if (! $shift) {
            return "Shift \"{$v['shift']}\" was not found.";
        }
        $year = $this->number($v['year']);
        $semester = $this->number($v['semester']);
        if ($year < 1 || $year > config('students.max_year_level') || $semester < 1 || $semester > config('students.semesters_per_year')) {
            return "Year \"{$v['year']}\" / Semester \"{$v['semester']}\" is not valid.";
        }

        $faculty = ($v['faculty'] ?? null) ? $this->match('faculty', $v['faculty']) : null;
        $majors = [];
        // A major name may itself contain "&" or "/", so the whole text is tried first, then split on "+" and ",".
        $names = ($v['major'] ?? null) === null ? [] : ($this->matchMajor($v['major'], $faculty) ? [$v['major']] : preg_split('/\s*[+,]\s*/', $v['major'], -1, PREG_SPLIT_NO_EMPTY));
        foreach ($names as $name) {
            $major = $this->matchMajor($name, $faculty);
            if (! $major) {
                return "Major \"{$name}\" was not found, or more than one major has this name (add the Faculty).";
            }
            $majors[] = $major->id;
        }

        $days = $this->days($v['days']);
        if (! $days) {
            return "Day \"{$v['days']}\" is not valid. Use MON, TUE, WED…";
        }
        if (count($days) > (int) config('attendance.days_per_week')) {
            return "Day \"{$v['days']}\": a class meets on one day a week. Give one day.";
        }
        $times = $this->times($v, $shift);
        if (! $times) {
            return 'Time is not valid. Use for example 5:30 - 8:30 PM.';
        }

        if ($term['starts_on'] === null) {
            $set = $this->calendar->termFor($year, $semester, $term['academic_year_id'], $batch->id, $days);
            if (! $set) {
                return "The academic calendar has no dates for {$batch->code} Year {$year}, Semester {$semester}, or it has two intakes (type Starts and Ends).";
            }
            $term = ['academic_year_id' => $set->academic_year_id, ...$set->dates()];
        }

        return [
            'campus_id' => $campus->id, 'batch_id' => $batch->id, 'shift_id' => $shift->id,
            ...AttendanceClass::majorColumns($majors),
            'year_level' => $year, 'semester' => $semester,
            'subject' => mb_substr($v['subject'], 0, 200), 'room' => isset($v['room']) ? mb_substr($v['room'], 0, 50) : null,
            'weekdays' => $days, 'start_time' => $times[0], 'end_time' => $times[1],
            ...$term,
        ];
    }

    private function saveClass(Lecturer $lecturer, array $data, int $userId, array &$report): void
    {
        // The same subject for the same students in the same term, whose days, time or room may have changed.
        $class = AttendanceClass::query()->where('lecturer_id', $lecturer->id)
            ->where(collect($data)->only(['campus_id', 'batch_id', 'shift_id', 'year_level', 'semester', 'subject'])->all())
            ->whereDate('starts_on', $data['starts_on'])->get()
            ->first(fn ($c) => $c->majorIds() == AttendanceClass::sortedIds($data['major_ids'] ?: array_filter([$data['major_id']])));
        if ($class) {
            $class->fill(array_filter($data, fn ($v) => $v !== null));
            $class->attendance_term_id = $this->calendar->termOf($class)?->id;
            $class->save();
            $report['classes_updated']++;
        } else {
            $class = new AttendanceClass([...$data, 'lecturer_id' => $lecturer->id, 'created_by' => $userId,
                'late_after_minutes' => config('attendance.late_after_minutes'), 'periods_per_meeting' => config('attendance.periods_per_meeting')]);
            $class->attendance_term_id = $this->calendar->termOf($class)?->id;
            $class->save();
            $report['classes_created']++;
        }
        $this->roster->sync($class);
    }

    private function match(string $list, string $text): ?Model
    {
        $text = $this->plain($text);

        return $this->lists[$list]->first(fn ($m) => in_array($text, array_map($this->plain(...), array_filter([$m->code, $m->name_en, $m->name_kh])), true));
    }

    private function matchMajor(string $text, ?Model $faculty): ?Model
    {
        $text = $this->plain($text);
        $found = $this->lists['major']->filter(fn ($m) => in_array($text, array_map($this->plain(...), array_filter([$m->code, $m->name_en, $m->name_kh])), true));
        if ($found->count() > 1 && $faculty) {
            $found = $found->where('faculty_id', $faculty->id);
        }

        return $found->count() === 1 ? $found->first() : null;
    }

    private function plain(string $text): string
    {
        return preg_replace('/^faculty of\s+/', '', mb_strtolower(trim(preg_replace('/\s+/u', ' ', $text))));
    }

    private function number(string $text): int
    {
        return self::ROMAN[strtoupper(trim($text))] ?? (int) preg_replace('/\D/', '', $text);
    }

    /** "MON, WED" / "Mon-Fri" / "Saturday & Sunday" => [1, 3]. @return list<int> */
    private function days(string $text): array
    {
        $day = fn (string $w) => self::DAYS[mb_strtolower(substr($w, 0, 3))] ?? null;
        if (preg_match('/^\s*([a-z]+)\s*[-–]\s*([a-z]+)\s*$/i', $text, $m) && $day($m[1]) && $day($m[2]) && $day($m[1]) < $day($m[2])) {
            return range($day($m[1]), $day($m[2]));
        }
        $days = array_map($day, preg_split('/[^a-z]+/i', $text, -1, PREG_SPLIT_NO_EMPTY));
        if ($days === [] || in_array(null, $days, true)) {
            return [];
        }
        $days = array_values(array_unique($days));
        sort($days);

        return $days;
    }

    /** Start and end as H:i, from Time or Start + End; empty = the shift's usual time. @return array{0: string, 1: string}|null */
    private function times(array $v, Model $shift): ?array
    {
        $text = ($v['time'] ?? null) ?: (isset($v['start'], $v['end']) ? "{$v['start']} - {$v['end']}" : null);
        if (! $text) {
            return config('attendance.shift_times')[$shift->code] ?? null;
        }
        if (! preg_match('/^\s*(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm)?\s*(?:-|–|to)\s*(\d{1,2})(?:[:.h](\d{2}))?\s*(am|pm)?\s*$/i', str_ireplace(['a.m.', 'p.m.'], ['am', 'pm'], $text), $m)) {
            return null;
        }
        [$h1, $m1, $h2, $m2] = [(int) $m[1], (int) ($m[2] ?: 0), (int) $m[4], (int) (($m[5] ?? '') ?: 0)];
        $endHalf = strtolower($m[6] ?? '');
        $startHalf = strtolower($m[3]);
        if ($endHalf === '' && $startHalf === '' && $h1 < 12 && $h2 <= 12 && in_array($shift->code, ['AFT', 'EVE'], true)) {
            $endHalf = 'pm'; // "5:30 - 8:30" of an evening class
        }
        $to24 = fn (int $h, string $half) => match (true) {
            $half === 'pm' && $h < 12 => $h + 12,
            $half === 'am' && $h === 12 => 0,
            default => $h,
        };
        $end = $to24($h2, $endHalf) * 60 + $m2;
        $start = $to24($h1, $startHalf ?: $endHalf) * 60 + $m1;
        if ($startHalf === '' && $start >= $end) {
            $start = $h1 * 60 + $m1; // "9:00 - 12:00 PM" starts in the morning
        }
        if ($start >= $end || $end >= 1440 || $m1 > 59 || $m2 > 59) {
            return null;
        }

        return [sprintf('%02d:%02d', intdiv($start, 60), $start % 60), sprintf('%02d:%02d', intdiv($end, 60), $end % 60)];
    }

    /** @return array<int, string> column index => field */
    private function mapHeaders(array $row): array
    {
        $map = [];
        foreach ($row as $col => $value) {
            $field = self::HEADERS[mb_strtolower(trim((string) CellValue::text($value)))] ?? null;
            if ($field && ! in_array($field, $map, true)) {
                $map[$col] = $field;
            }
        }

        return $map;
    }
}
