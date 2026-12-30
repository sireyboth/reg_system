<?php

namespace App\Services\Attendance;

use App\Models\AcademicYear;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceGrade;
use App\Models\Student;
use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The "Academic Report Card" for a student and their parents: every subject of one semester, first with its
 * E-Grade scores, then with its attendance. Works for one student or a whole class with the same few queries.
 */
class ReportCard
{
    public function __construct(private EGrade $grades) {}

    /**
     * The semesters a student has classes in, newest first.
     *
     * @return list<array{year_level: int, semester: int}>
     */
    public function terms(int $studentId): array
    {
        return DB::table('attendance_class_students as cs')->join('attendance_classes as c', 'c.id', '=', 'cs.attendance_class_id')->whereNull('c.deleted_at')
            ->where('cs.student_id', $studentId)->where(self::onCard(...))
            ->distinct()->orderByDesc('c.year_level')->orderByDesc('c.semester')
            ->get(['c.year_level', 'c.semester'])
            ->map(fn ($t) => ['year_level' => (int) $t->year_level, 'semester' => (int) $t->semester])->all();
    }

    /** Classes the student is in now, and those they left by changing campus: that attendance is still theirs. */
    private static function onCard(Builder $query): void
    {
        $query->whereNull('cs.left_on')->orWhereNotNull('cs.campus_transfer_id');
    }

    /**
     * @param  list<int>  $studentIds
     * @return list<array<string, mixed>> one card per student who has a class in that semester, by name
     */
    public function cards(array $studentIds, int $yearLevel, int $semester): array
    {
        $links = DB::table('attendance_class_students as cs')->join('attendance_classes as c', 'c.id', '=', 'cs.attendance_class_id')->whereNull('c.deleted_at')
            ->whereIn('cs.student_id', $studentIds)->where(self::onCard(...))
            ->where('c.year_level', $yearLevel)->where('c.semester', $semester)
            ->get(['cs.student_id', 'cs.attendance_class_id', 'cs.remark', 'cs.left_on'])->groupBy('student_id');
        $before = OldCampusAttendance::of($links->flatten(1)->whereNotNull('left_on'));
        $classIds = $links->flatten(1)->pluck('attendance_class_id')->unique()->values()->all();
        $classes = AttendanceClass::query()->with('lecturer')->whereIn('id', $classIds)->orderBy('id')->get()->keyBy('id');
        $counts = EGrade::markCounts($classIds, $links->keys()->all());
        $grades = AttendanceGrade::query()->whereIn('attendance_class_id', $classIds)->whereIn('student_id', $links->keys())
            ->get()->keyBy(fn ($g) => "{$g->attendance_class_id}-{$g->student_id}");
        $today = AttendanceClass::localToday()->format('Y-m-d');
        $todayMarks = DB::table('attendance_records as r')->join('attendance_sessions as s', 's.id', '=', 'r.attendance_session_id')
            ->whereIn('s.attendance_class_id', $classIds)->where('s.date', $today)->whereIn('r.student_id', $links->keys())
            ->orderBy('r.period')->get(['s.attendance_class_id as class_id', 'r.student_id', 'r.status'])
            ->groupBy(fn ($r) => "{$r->class_id}-{$r->student_id}");
        // Make-up and substitute days the student has a mark for.
        $changedDays = DB::table('attendance_records as r')->join('attendance_sessions as s', 's.id', '=', 'r.attendance_session_id')
            ->whereIn('s.attendance_class_id', $classIds)->whereNotNull('s.kind')->whereIn('r.student_id', $links->keys())
            ->distinct()->orderBy('s.date')->get(['s.attendance_class_id as class_id', 'r.student_id', 's.date', 's.kind'])
            ->groupBy(fn ($r) => "{$r->class_id}-{$r->student_id}");
        $meetsToday = AttendanceClass::query()->whereIn('id', $classIds)->meetingToday()->pluck('id')->flip();
        $years = AcademicYear::query()->whereIn('id', $classes->pluck('academic_year_id')->filter())->pluck('name_en', 'id');

        // The campus limit does not apply: the caller already decided who may see these students.
        $students = Student::query()->withoutGlobalScopes()->whereNull('deleted_at')->with(['major.faculty', 'batch'])
            ->whereIn('id', $links->keys())->orderBy('name_en')->get();

        return $students->map(function (Student $s) use ($links, $before, $classes, $counts, $grades, $todayMarks, $changedDays, $meetsToday, $years, $today, $yearLevel, $semester) {
            $mine = $links[$s->id]->whereNull('left_on')->map(fn ($l) => [$classes[$l->attendance_class_id], $l->remark]);
            // Just moved and not in a class of the new campus yet: the old class still tells the academic year.
            $first = $mine->first()[0] ?? $classes[$links[$s->id]->first()->attendance_class_id];

            return [
                'student' => [
                    'id' => $s->id,
                    'student_code' => $s->student_code,
                    'name_en' => $s->name_en,
                    'name_kh' => $s->name_kh,
                    'major' => $s->major?->code ?: $s->major?->name_en,
                    'faculty' => $s->major?->faculty?->name_en,
                    'batch' => $s->batch?->code ?: $s->batch?->name_en,
                ],
                'year_level' => $yearLevel,
                'semester' => $semester,
                'academic_year' => $years[$first->academic_year_id] ?? null,
                'room' => $mine->map(fn ($m) => $m[0]->room)->filter()->unique()->implode(', ') ?: null,
                'time' => $mine->map(fn ($m) => $m[0]->timeText())->unique()->implode(', '),
                'date' => $today,
                // `counted`: the same subject goes on at the new campus, so these absences are in its total and alert.
                'before_transfer' => array_map(fn ($old) => [...$old, 'counted' => $mine->contains(fn ($m) => OldCampusAttendance::sameSubject($m[0]->subject, $old['subject']))], $before[$s->id] ?? []),
                'subjects' => $mine->map(function ($m) use ($s, $before, $counts, $grades, $todayMarks, $changedDays, $meetsToday) {
                    [$class, $remark] = $m;
                    $key = "{$class->id}-{$s->id}";
                    $totals = $counts[$key] ?? AbsenceRules::totals([]);
                    $letters = (array) config('attendance.statuses');

                    return [
                        'class_id' => $class->id,
                        'subject' => $class->subject,
                        'lecturer' => $class->lecturer?->name_en,
                        'totals' => $totals,
                        'attendance_remark' => $remark,
                        'changed_days' => ($changedDays[$key] ?? collect())->map(fn ($d) => ['date' => $d->date, 'kind' => $d->kind])->values()->all(),
                        // Today's letters ("P P"), "-" when the class meets today but has no mark yet, null = no class.
                        'today' => isset($todayMarks[$key])
                            ? $todayMarks[$key]->map(fn ($r) => $letters[$r->status]['letter'] ?? '')->implode(' ')
                            : (isset($meetsToday[$class->id]) ? '-' : null),
                        'max' => $class->gradeMax(),
                        ...$this->grades->result($totals, $grades[$key] ?? null, $class->gradeMax(), OldCampusAttendance::absences($before[$s->id] ?? [], $class->subject)),
                    ];
                })->values()->all(),
            ];
        })->values()->all();
    }
}
