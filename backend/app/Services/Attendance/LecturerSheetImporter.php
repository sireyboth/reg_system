<?php

namespace App\Services\Attendance;

use App\Models\AcademicYear;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\Holiday;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Imports many lecturers' attendance workbooks at once: makes the class of each sheet (if it is not there yet) and
 * saves its marks. Rules agreed with the registrar (2027-01-01):
 *
 *  - a lecturer who is not in the system: the whole sheet is refused, never created or guessed;
 *  - the student list of the system is the truth. The ID decides; when the ID belongs to somebody else or to nobody,
 *    the student with exactly this name and nearly this ID is meant. Otherwise the line is refused;
 *  - missing and wrong dates follow the class day (LecturerSheetDays); a day on another weekday is a make-up day;
 *  - Unpaid students' marks are imported: they happened.
 *  - a mark already in the system stays.
 */
class LecturerSheetImporter
{
    private const MAKEUP_NOTE = "Imported from lecturer's sheet";

    private const DAYS = ['mon' => 1, 'tue' => 2, 'wed' => 3, 'wen' => 3, 'thu' => 4, 'fri' => 5, 'sat' => 6, 'sun' => 7];

    private ?Collection $students = null;

    private ?Collection $byName = null;

    private ?Collection $lecturers = null;

    public function __construct(private LecturerSheet $reader, private LecturerSheetDays $dates, private ClassRoster $roster, private AttendanceMarks $marks) {}

    /**
     * @return array{status: 'ready'|'refused'|'skipped', reason: ?string, class: ?string, new_class: bool, students: int, listed: int, added: int, same: int, kept: int,
     *     days: int, makeup: int, fixed: list<string>, problems: list<string>}
     */
    public function import(string $path, User $user, bool $dryRun, ?string $name = null): array
    {
        $report = ['status' => 'skipped', 'reason' => null, 'class' => null, 'new_class' => false, 'students' => 0, 'listed' => 0, 'added' => 0, 'same' => 0, 'kept' => 0, 'days' => 0, 'makeup' => 0, 'fixed' => [], 'problems' => []];
        $name ??= basename($path); // an uploaded file is stored under another name
        if (preg_match('/^Copy of /i', $name)) {
            return ['reason' => 'A copy of another file'] + $report;
        }
        $sheet = $this->reader->read($path);
        if ($sheet === null) {
            return ['reason' => 'No filled-in attendance sheet (Att) in this file'] + $report;
        }
        $report['class'] = "{$sheet['lecturer']} · {$sheet['subject']} · {$sheet['shift']} · {$sheet['majors']}";
        $report['status'] = 'refused';

        $lecturer = $this->lecturer($sheet['lecturer']);
        if (is_string($lecturer)) {
            return ['reason' => $lecturer] + $report;
        }
        $lines = $this->match($sheet['students'], $report);
        if ($lines === []) {
            return ['reason' => 'None of its students was found'] + $report;
        }
        $held = $this->heldDays($sheet, $lines);
        $weekday = $this->weekday($sheet, $held, $name);
        if ($weekday === null) {
            return ['reason' => 'The class day is not known: no dates, and no day in the file name'] + $report;
        }
        $data = $this->classData($sheet, $lines, $weekday);
        if (is_string($data)) {
            return ['reason' => $data] + $report;
        }
        $campuses = $user->campusIds();
        if ($campuses !== null && ! in_array($data['campus_id'], $campuses)) {
            return ['reason' => 'This class is at a campus you cannot change'] + $report;
        }
        $class = $this->findClass($lecturer, $data);
        if ($class?->disabled_at !== null) {
            return ['reason' => 'This class is disabled in the system. Enable it first'] + $report;
        }
        $report['status'] = 'ready';
        $report['students'] = count($lines);
        $marks = $this->readMarks($sheet, $lines, $held, $weekday, $report);

        DB::beginTransaction();
        try {
            $report['new_class'] = $class === null;
            $class ??= AttendanceClass::query()->create([...$data, 'lecturer_id' => $lecturer->id, 'created_by' => $user->id,
                'late_after_minutes' => config('attendance.late_after_minutes'), 'periods_per_meeting' => config('attendance.periods_per_meeting')]);
            $this->roster->sync($class);
            $this->list($class, $lines, $marks);
            $saved = $this->marks->add($class, $marks, $user);
            $report = [...$report, ...$saved, 'listed' => $class->students()->count()];
            $dryRun ? DB::rollBack() : DB::commit();
        } catch (\Throwable $e) {
            DB::rollBack();
            throw $e;
        }
        $report['days'] = count(array_unique(array_column($marks, 'date')));
        $report['makeup'] = count(array_unique(array_column(array_filter($marks, fn ($m) => $m['kind'] !== null), 'date')));

        return $report;
    }

    // ---- Who ------------------------------------------------------------------------------------

    private function lecturer(string $text): Lecturer|string
    {
        $this->lecturers ??= Lecturer::query()->orderBy('id')->get(['id', 'code', 'name_en']);
        $name = preg_replace(['/^(Mrs|Mr|Ms|Dr|Prof)\b[.,]?\s*/i', '/,?\s*Ph\.?\s*D\.?/i'], '', $text);
        $name = collect((array) config('attendance.lecturer_spellings'))->first(fn ($system, $sheet) => $this->plain($sheet) === $this->plain($name)) ?? $name;
        // Typed with a space too many ("SAINGP AGNARITH") it is still the same name.
        $words = $this->words($this->lecturers->first(fn ($l) => $this->plain($l->name_en) === $this->plain($name))?->name_en ?? $name);
        // The system has some names the other way round (first name first), so the order does not count.
        $found = $this->lecturers->filter(fn ($l) => $this->words($l->name_en) === $words);
        // Some lecturers were typed in twice: with their staff ID, and later with the name only. The staff ID is the full record.
        if ($found->count() > 1 && ($withCode = $found->whereNotNull('code'))->count() === 1) {
            $found = $withCode;
        }
        if ($found->count() === 1) {
            return $found->first();
        }
        if ($found->count() > 1) {
            return "Lecturer \"{$name}\" is in the system more than once (".$found->pluck('code')->implode(', ').')';
        }
        $near = $this->lecturers->filter(function ($l) use ($words) {
            $theirs = $this->words($l->name_en);
            similar_text(implode(' ', $words), implode(' ', $theirs), $percent);

            return $percent >= 85 || (count($words) > 1 && array_diff($words, $theirs) === []);
        });

        return "Lecturer \"{$name}\" is not in the system".($near->isNotEmpty() ? '. Maybe: '.$near->map(fn ($l) => "{$l->name_en} ({$l->code})")->implode(', ') : '');
    }

    /** @return list<string> */
    private function words(?string $name): array
    {
        $words = preg_split('/[^\p{L}]+/u', mb_strtoupper((string) $name), -1, PREG_SPLIT_NO_EMPTY);
        sort($words);

        return $words;
    }

    /**
     * The student of every line.
     *
     * @return list<array{student: object, marks: list<list<?string>>}>
     */
    private function match(array $lines, array &$report): array
    {
        $out = $seen = [];
        foreach ($lines as $line) {
            $label = trim(($line['code'] ?? 'No ID').' '.$line['name']);
            [$student, $fixed] = $this->student($line['code'], $line['name']);
            if ($student === null) {
                $report['problems'][] = "{$label}: {$fixed}";

                continue;
            }
            if (isset($seen[$student->student_code])) {
                $report['problems'][] = "{$label}: in the sheet twice. Only the first line was read";

                continue;
            }
            $seen[$student->student_code] = true;
            if ($fixed !== null) {
                $report['fixed'][] = "{$label}: {$fixed}";
            }
            $out[] = ['student' => $student, 'marks' => $line['marks']];
        }

        return $out;
    }

    /** @return array{0: ?object, 1: ?string} the student and what was corrected, or null and why not */
    private function student(?string $code, ?string $name): array
    {
        $this->loadStudents();
        $own = $code !== null ? ($this->students[mb_strtolower($code)] ?? null) : null;
        $plain = $this->plain($name);
        if ($own && ($plain === '' || $plain === $this->plain($own->name_en) || $plain === $this->plain($own->name_kh))) {
            return [$own, null];
        }
        $sameName = ($this->byName[$plain] ?? collect())->filter(fn ($s) => $code !== null && levenshtein($s->student_code, $code) <= 2);
        if ($plain !== '' && $sameName->count() === 1) {
            return [$sameName->first(), "the ID is {$sameName->first()->student_code}"];
        }
        if ($own) {
            similar_text($plain, $this->plain($own->name_en), $percent);

            return $percent >= 75 ? [$own, "the name is {$own->name_en}"] : [null, "this ID is {$own->name_en} in the system"];
        }

        return [null, 'not in the student list'];
    }

    private function plain(?string $name): string
    {
        return mb_strtoupper(preg_replace('/[^\p{L}\p{M}]+/u', '', (string) $name));
    }

    /** Every student once (by ID), the newest registration, with the status of their current semester. */
    private function loadStudents(): void
    {
        if ($this->students !== null) {
            return;
        }
        $status = DB::table('students as s')->join('student_term_records as t', fn ($j) => $j->on('t.student_id', '=', 's.id')
            ->on('s.current_year_level', '=', 't.year_level')->on('s.current_semester', '=', 't.semester'))
            ->whereNull('s.deleted_at')->orderBy('t.id')->pluck('t.status', 's.id');
        $active = array_flip((array) config('students.monthly_report.active'));
        $this->students = DB::table('students')->whereNull('deleted_at')->where('class_only', false)
            ->get(['id', 'student_code', 'name_en', 'name_kh', 'campus_id', 'batch_id', 'shift_id', 'major_id'])
            ->each(fn ($s) => $s->status = $status[$s->id] ?? null)
            // The last of an ID wins: an Active registration before one that stopped, then the newest.
            ->sortBy([fn ($a, $b) => [isset($active[$a->status]), $a->id] <=> [isset($active[$b->status]), $b->id]])
            ->keyBy(fn ($s) => mb_strtolower($s->student_code));
        $this->byName = $this->students->values()->groupBy(fn ($s) => $this->plain($s->name_en));
    }

    // ---- When -----------------------------------------------------------------------------------

    /** Day columns with at least one mark. @return array<int, array{dates: list<?string>, marked: int}> */
    private function heldDays(array $sheet, array $lines): array
    {
        $held = [];
        foreach ($sheet['days'] as $i => $dates) {
            $marked = count(array_filter($lines, fn ($l) => $this->letter($l['marks'][$i][0]) || $this->letter($l['marks'][$i][1])));
            if ($marked) {
                $held[$i] = ['dates' => $dates, 'marked' => $marked];
            }
        }

        return $held;
    }

    /** The weekday most marks were given on; without dates, the day in the file name. */
    private function weekday(array $sheet, array $held, string $name): ?int
    {
        $count = [];
        foreach ($held as $day) {
            $date = $day['dates'][0] ?? $day['dates'][1];
            if ($date !== null && $date >= $sheet['term']['starts_on'] && $date <= ($sheet['term']['makeup_ends_on'] ?? $sheet['term']['ends_on'])) {
                $iso = CarbonImmutable::parse($date)->dayOfWeekIso;
                $count[$iso] = ($count[$iso] ?? 0) + $day['marked'];
            }
        }
        if ($count) {
            arsort($count);

            return array_key_first($count);
        }

        return preg_match_all('/(?<![a-z])(mon|tue|wed|wen|thu|fri|sat|sun)[a-z]*/i', $name, $m) ? self::DAYS[strtolower(end($m[1]))] : null;
    }

    /** @return list<array{student: object, date: string, period: int, status: string, kind: ?string, kind_note: ?string}> */
    private function readMarks(array $sheet, array $lines, array $held, int $weekday, array &$report): array
    {
        $holidays = Holiday::query()->get()->keyBy(fn ($h) => $h->date->format('Y-m-d'))->all();
        $numbers = array_keys($held);
        $days = $this->dates->resolve(array_values($held), count($lines), $weekday, $sheet['term'], $holidays, AttendanceClass::localToday()->format('Y-m-d'));
        $marks = $odd = [];
        foreach ($days as $k => $day) {
            $column = $numbers[$k];
            if ($day['note'] !== null) {
                $report[$day['date'] ? 'fixed' : 'problems'][] = 'Class day '.($column + 1).' '.$day['note'].($day['date'] ? '' : ". Its {$held[$column]['marked']} students' marks are not imported");
            }
            if ($day['date'] === null) {
                continue;
            }
            $makeup = CarbonImmutable::parse($day['date'])->dayOfWeekIso !== $weekday || $day['date'] > $sheet['term']['ends_on'];
            foreach ($lines as $line) {
                foreach ($line['marks'][$column] as $p => $text) {
                    if (($status = $this->letter($text)) !== null) {
                        $marks[] = ['student' => $line['student'], 'date' => $day['date'], 'period' => $p + 1, 'status' => $status,
                            'kind' => $makeup ? 'makeup' : null, 'kind_note' => $makeup ? self::MAKEUP_NOTE : null];
                    } elseif ($text !== null) {
                        $odd[] = "{$line['student']->student_code} {$day['date']}: \"{$text}\" is not P, L, E or U";
                    }
                }
            }
        }
        array_push($report['problems'], ...$odd);

        return $marks;
    }

    private function letter(?string $text): ?string
    {
        foreach ((array) config('attendance.statuses') as $key => $status) {
            if ($text !== null && mb_strtoupper($text) === $status['letter']) {
                return $key;
            }
        }

        return null;
    }

    // ---- The class ------------------------------------------------------------------------------

    /** @return array<string, mixed>|string the class's columns, or what is missing */
    private function classData(array $sheet, array $lines, int $weekday): array|string
    {
        $batch = Batch::query()->where('code', 'B'.preg_replace('/\D/', '', $sheet['batch']))->first();
        $shift = Shift::query()->whereRaw('lower(name_en) = ?', [mb_strtolower($sheet['shift'])])->first();
        if (! $batch || ! $shift) {
            return ! $batch ? "{$sheet['batch']} is not in the system" : "Shift \"{$sheet['shift']}\" is not in the system";
        }
        $students = collect($lines)->pluck('student');
        $campus = Campus::query()->find($students->countBy('campus_id')->sortDesc()->keys()->first());
        if (! $campus) {
            return 'The campus is not known';
        }
        // The sheet writes majors in many ways (TOUR, Tourism, Arch+law): it says how many there are, the students' own say which.
        $count = count(preg_split('/\s*\+\s*/', trim((string) $sheet['majors']), -1, PREG_SPLIT_NO_EMPTY));
        $majors = $students->where('batch_id', $batch->id)->whereNotNull('major_id')->countBy('major_id')->sortDesc()->keys()->take($count)->all();
        $times = preg_match('/^(\d{1,2}:\d{2})\s*(AM|PM)?\s*-\s*(\d{1,2}:\d{2})\s*(AM|PM)$/i', (string) $sheet['time'], $m)
            ? [CarbonImmutable::parse($m[1].' '.($m[2] ?: $m[4]))->format('H:i'), CarbonImmutable::parse("{$m[3]} {$m[4]}")->format('H:i')]
            : config("attendance.shift_times.{$shift->code}"); // weekend sheets have no time, only "Saturday"

        return [
            'campus_id' => $campus->id, 'batch_id' => $batch->id, 'shift_id' => $shift->id, ...AttendanceClass::majorColumns($majors),
            'academic_year_id' => $sheet['academic_year'] ? AcademicYear::query()->where('name_en', $sheet['academic_year'])->value('id') : null,
            'year_level' => (int) $sheet['year'], 'semester' => (int) $sheet['semester'],
            'subject' => mb_substr($sheet['subject'], 0, 200), 'room' => $sheet['room'],
            'weekdays' => [$weekday], 'start_time' => $times[0], 'end_time' => $times[1], ...$sheet['term'],
        ];
    }

    /** The class made by an earlier import (or on screen), so importing again adds no second one. */
    private function findClass(Lecturer $lecturer, array $data): ?AttendanceClass
    {
        return AttendanceClass::query()->where('lecturer_id', $lecturer->id)
            ->where(collect($data)->only(['campus_id', 'batch_id', 'shift_id', 'year_level', 'semester', 'subject'])->all())
            ->get()->first(fn ($c) => $c->weekdays == $data['weekdays'] && $c->majorIds() == AttendanceClass::sortedIds($data['major_ids'] ?: array_filter([$data['major_id']])));
    }

    /**
     * The main list filled the class already. The sheet's other students: who still comes (Add Subject, Retake,
     * another shift) is added by hand; who stopped keeps their marks under "No longer in this class".
     */
    private function list(AttendanceClass $class, array $lines, array $marks): void
    {
        $listed = DB::table('attendance_class_students')->where('attendance_class_id', $class->id)->pluck('student_id')->flip();
        $recent = collect($marks)->pluck('date')->unique()->sortDesc()->take(3)->flip();
        $comes = collect($marks)->filter(fn ($m) => isset($recent[$m['date']]) && in_array($m['status'], ['present', 'late'], true))->pluck('student.id')->flip();
        $drop = (array) config('students.monthly_report.drop');
        $now = now();
        $rows = [];
        foreach ($lines as $line) {
            $s = $line['student'];
            if (isset($listed[$s->id])) {
                continue;
            }
            $stays = isset($comes[$s->id]) && ! in_array($s->status, $drop, true);
            $rows[] = [
                'attendance_class_id' => $class->id, 'student_id' => $s->id, 'added_by_hand' => $stays, 'joined_on' => $class->starts_on->format('Y-m-d'),
                'left_on' => $stays ? null : AttendanceClass::localToday()->format('Y-m-d'), 'created_at' => $now, 'updated_at' => $now,
            ];
        }
        DB::table('attendance_class_students')->insert($rows);
    }
}
