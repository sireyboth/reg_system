<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceGrade;
use App\Models\StudentRetake;
use App\Services\Grading\GradingService;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * The E-Grade of a class: attendance (counted from the marks, unless the lecturer typed another number),
 * homework, assignment, mid-term and semester exam, up to 100. The lecturer may change how the 100 marks are
 * split between them (AttendanceClass::gradeMax). Letter, grade point and pass mark come from
 * GradingService, the same as everywhere else in the system. Nothing here is saved to the transcript.
 */
class EGrade
{
    public function __construct(private GradingService $grading) {}

    /** One row per student in the class now, by name. */
    public function rows(AttendanceClass $class): array
    {
        $students = $class->students()->with(['major', 'degreeType'])->orderBy('name_en')
            ->get(['students.id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'degree_type_id']);
        $counts = self::markCounts([$class->id], $students->modelKeys());
        $grades = AttendanceGrade::query()->where('attendance_class_id', $class->id)->get()->keyBy('student_id');
        $degrees = self::retakeLabels($class, $students);
        $oldAbsences = OldCampusAttendance::absencesInto($class, $students->modelKeys());

        $unpaid = UnpaidStudents::among($students->modelKeys());

        return $students->map(fn ($s) => [
            'id' => $s->id,
            'see_office' => isset($unpaid[$s->id]),
            'student_code' => $s->student_code,
            'name_en' => $s->name_en,
            'name_kh' => $s->name_kh,
            'gender' => $s->gender,
            'major' => $s->major?->code ?: $s->major?->name_en,
            'degree' => $degrees[$s->id] ?? self::degree($s->degreeType?->code),
            ...$this->result($counts["{$class->id}-{$s->id}"] ?? AbsenceRules::totals([]), $grades[$s->id] ?? null, $class->gradeMax(), $oldAbsences[$s->id] ?? 0),
        ])->values()->all();
    }

    /**
     * A filled-in example for a lecturer whose class has no students or scores yet. The people are made up; the
     * numbers go through the real rules, so the example always agrees with them. Never saved, never exported.
     *
     * @param  array<string, int>  $max  AttendanceClass::gradeMax
     */
    public function sample(array $max): array
    {
        return array_map(function (int $i, array $row) use ($max) {
            [$marks, $parts, $remark] = $row;
            // Each part is given as a share of its marks, rounded to half a mark.
            $of = fn (float $share, string $part) => round($share * $max[$part] * 2) / 2;
            $grade = new AttendanceGrade([
                'homework_1' => $of($parts[0], 'homework'), 'homework_2' => $of($parts[1], 'homework'), 'homework_3' => $of($parts[2], 'homework'),
                'assignment' => $of($parts[3], 'assignment'), 'midterm' => $of($parts[4], 'midterm'), 'final' => $of($parts[5], 'final'), 'remark' => $remark,
            ]);

            return [
                'id' => -$i, 'student_code' => sprintf('SAMPLE%d', $i), 'name_en' => 'SAMPLE STUDENT '.$i, 'name_kh' => null,
                'gender' => null, 'major' => null, 'degree' => '',
                ...$this->result(array_combine(['present', 'late', 'excused', 'unexcused'], $marks), $grade, $max),
            ];
        }, range(1, 5), [
            [[30, 0, 0, 0], [0.95, 0.9, 1, 0.95, 0.9, 0.92], 'Excellent'],
            [[27, 3, 0, 0], [0.8, 0.85, 0.8, 0.85, 0.8, 0.8], null],
            [[27, 0, 2, 1], [0.7, 0.75, 0.7, 0.7, 0.65, 0.7], null],
            [[24, 0, 0, 6], [0.6, 0.6, 0.5, 0.6, 0.55, 0.55], 'Many absences'],
            [[14, 0, 0, 16], [0.3, 0.2, 0, 0.3, 0.3, 0.25], 'Stopped coming'],
        ]);
    }

    /**
     * @param  array<string, int>  $totals  the student's marks in the class
     * @param  array<string, int>  $max  AttendanceClass::gradeMax
     * @param  int  $oldAbsences  absences of this subject at the campus the student moved from (OldCampusAttendance)
     * @return array<string, mixed>
     */
    public function result(array $totals, ?AttendanceGrade $grade, array $max, int $oldAbsences = 0): array
    {
        // The attendance score is out of 10; here it counts for as many marks as attendance gives in this class.
        $score = AbsenceRules::score($totals);
        $counted = $score === null ? null : round($score / (float) config('attendance.score.max') * $max['attendance'], 2);
        $attendance = $grade?->attendance ?? $counted;
        $quizzes = array_filter([$grade?->homework_1, $grade?->homework_2, $grade?->homework_3], fn ($v) => $v !== null);
        $homework = $quizzes ? round(array_sum($quizzes) / count($quizzes), 2) : null;
        $total = round((float) $attendance + (float) $homework + (float) $grade?->assignment + (float) $grade?->midterm + (float) $grade?->final, 2);
        $scale = $this->grading->gradeFor(min(100, $total));
        $absences = AbsenceRules::absences($totals) + $oldAbsences;

        return [
            'attendance_score' => $score,
            // "28.5 of 30": the points and the sessions they come from.
            'attendance_points' => AbsenceRules::points($totals),
            'attendance_sessions' => array_sum($totals),
            'attendance_counted' => $counted,
            'attendance_typed' => $grade?->attendance,
            'attendance' => $attendance,
            'homework_1' => $grade?->homework_1,
            'homework_2' => $grade?->homework_2,
            'homework_3' => $grade?->homework_3,
            'homework' => $homework,
            'assignment' => $grade?->assignment,
            'midterm' => $grade?->midterm,
            'final' => $grade?->final,
            'total' => $total,
            'letter' => $scale->letter,
            'grade_point' => (float) $scale->grade_point,
            'passed' => $this->grading->isPassingScore($total),
            'remark' => $grade?->remark,
            'absences' => $absences,
            'absences_before' => $oldAbsences,
            'alert' => AbsenceRules::alert($absences),
        ];
    }

    /**
     * Marks of many students in many classes, in one query.
     *
     * @return array<string, array<string, int>> "class-student" => status => count
     */
    public static function markCounts(array $classIds, array $studentIds): array
    {
        $out = [];
        foreach (array_chunk($studentIds, 500) as $ids) {
            $rows = DB::table('attendance_records as r')->join('attendance_sessions as s', 's.id', '=', 'r.attendance_session_id')
                ->whereIn('s.attendance_class_id', $classIds)->whereIn('r.student_id', $ids)
                ->groupBy('s.attendance_class_id', 'r.student_id', 'r.status')
                ->get(['s.attendance_class_id as class_id', 'r.student_id', 'r.status', DB::raw('count(*) as n')]);
            foreach ($rows as $row) {
                $key = "{$row->class_id}-{$row->student_id}";
                $out[$key] ??= AbsenceRules::totals([]);
                $out[$key][$row->status] = (int) $row->n;
            }
        }

        return $out;
    }

    /** "BA" as on the sheets, from the degree type code. */
    public static function degree(?string $code): string
    {
        return $code ? (string) (config('attendance.degree_short')[strtoupper($code)] ?? $code) : '';
    }

    /**
     * The sheets print "Retake Subject" / "Add Subject" in the Degree column for a student who was added to the
     * class for this subject only (Retake & Add Subject page).
     *
     * @return array<int, string> student id => label
     */
    public static function retakeLabels(AttendanceClass $class, Collection $students): array
    {
        $added = $students->filter(fn ($s) => $s->pivot->added_by_hand)->modelKeys();
        if (! $added) {
            return [];
        }
        $subject = mb_strtolower((string) StudentRetake::normalizeSubject($class->subject));

        return StudentRetake::query()->whereIn('student_id', $added)->orderBy('id')->get(['student_id', 'type', 'subject'])
            ->filter(fn ($r) => mb_strtolower((string) StudentRetake::normalizeSubject($r->subject)) === $subject)
            ->mapWithKeys(fn ($r) => [$r->student_id => str_contains($r->type, 'add') ? 'Add Subject' : 'Retake Subject'])->all();
    }
}
