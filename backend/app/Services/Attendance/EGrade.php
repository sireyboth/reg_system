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

        return $students->map(fn ($s) => [
            'id' => $s->id,
            'student_code' => $s->student_code,
            'name_en' => $s->name_en,
            'name_kh' => $s->name_kh,
            'gender' => $s->gender,
            'major' => $s->major?->code ?: $s->major?->name_en,
            'degree' => $degrees[$s->id] ?? self::degree($s->degreeType?->code),
            ...$this->result($counts["{$class->id}-{$s->id}"] ?? AbsenceRules::totals([]), $grades[$s->id] ?? null, $class->gradeMax()),
        ])->values()->all();
    }

    /**
     * @param  array<string, int>  $totals  the student's marks in the class
     * @param  array<string, int>  $max  AttendanceClass::gradeMax
     * @return array<string, mixed>
     */
    public function result(array $totals, ?AttendanceGrade $grade, array $max): array
    {
        // The attendance score is out of 10; here it counts for as many marks as attendance gives in this class.
        $score = AbsenceRules::score($totals);
        $counted = $score === null ? null : round($score / (float) config('attendance.score.max') * $max['attendance'], 2);
        $attendance = $grade?->attendance ?? $counted;
        $quizzes = array_filter([$grade?->homework_1, $grade?->homework_2, $grade?->homework_3], fn ($v) => $v !== null);
        $homework = $quizzes ? round(array_sum($quizzes) / count($quizzes), 2) : null;
        $total = round((float) $attendance + (float) $homework + (float) $grade?->assignment + (float) $grade?->midterm + (float) $grade?->final, 2);
        $scale = $this->grading->gradeFor(min(100, $total));
        $alert = AbsenceRules::alert(AbsenceRules::absences($totals));

        return [
            'attendance_score' => $score,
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
            'alert' => $alert,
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
