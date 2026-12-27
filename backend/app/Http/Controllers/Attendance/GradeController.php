<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceGrade;
use App\Models\Student;
use App\Services\Attendance\EGrade;
use App\Services\Attendance\ReportCard;
use App\Services\Attendance\UnpaidStudents;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/** The E-Grade of a class (lecturers: their own classes) and the report cards (office only). */
class GradeController extends Controller
{
    public function index(Request $request, AttendanceClass $class, EGrade $grades): JsonResponse
    {
        $this->authorizeClass($request, $class);

        return response()->json(['data' => $this->sheet($class, $grades)]);
    }

    /**
     * How the 100 marks are split between the parts in this class. Always exactly 100 together, and never less for
     * a part than a score already typed there, so no student is left with more than the part gives.
     */
    public function updateMax(Request $request, AttendanceClass $class, EGrade $grades): JsonResponse
    {
        $this->authorizeClass($request, $class);
        $standard = (array) config('attendance.grade_max');
        $data = array_map('intval', $request->validate(array_map(fn () => ['required', 'integer', 'between:0,100'], $standard)));
        if (($total = array_sum($data)) !== 100) {
            throw ValidationException::withMessages(['total' => ["The parts must make exactly 100 marks together. Now they make {$total}."]]);
        }

        $highest = AttendanceGrade::query()->where('attendance_class_id', $class->id)->toBase()
            ->selectRaw(implode(', ', array_map(fn ($f) => "max({$f}) as {$f}", AttendanceGrade::SCORES)))->first();
        $errors = [];
        foreach ($data as $part => $max) {
            $typed = (float) max($part === 'homework' ? [$highest->homework_1, $highest->homework_2, $highest->homework_3] : [$highest->{$part}]);
            if ($typed > $max) {
                $errors[$part] = ["A student already has {$typed} here. Use {$typed} or more, or change that score first."];
            }
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }

        // The standard split is stored as empty, so the class keeps following it.
        $class->update(['grade_max' => $data == $standard ? null : $data]);

        return response()->json(['data' => $this->sheet($class, $grades)]);
    }

    /** One student's scores. Only the fields sent are changed; an empty attendance goes back to the counted one. */
    public function update(Request $request, AttendanceClass $class, int $student, EGrade $grades): JsonResponse
    {
        $this->authorizeClass($request, $class);
        abort_unless($class->students()->whereKey($student)->exists(), 422, 'This student is not on the class list.');
        abort_if(! $request->user()->hasPermission('attendance.create') && isset(UnpaidStudents::among([$student])[$student]), 403, "This student has to see the Registrar's Office first.");
        $max = $class->gradeMax();
        $score = fn (int|float $limit) => ['sometimes', 'nullable', 'numeric', 'min:0', "max:{$limit}"];
        $data = $request->validate([
            'attendance' => $score($max['attendance']),
            'homework_1' => $score($max['homework']),
            'homework_2' => $score($max['homework']),
            'homework_3' => $score($max['homework']),
            'assignment' => $score($max['assignment']),
            'midterm' => $score($max['midterm']),
            'final' => $score($max['final']),
            'remark' => ['sometimes', 'nullable', 'string', 'max:255'],
        ]);

        $grade = AttendanceGrade::query()->updateOrCreate(
            ['attendance_class_id' => $class->id, 'student_id' => $student],
            [...$data, 'updated_by' => $request->user()->id],
        );
        $counts = EGrade::markCounts([$class->id], [$student]);

        return response()->json(['data' => ['id' => $student, ...$grades->result($counts["{$class->id}-{$student}"] ?? [], $grade->refresh(), $max)]]);
    }

    /** Report cards of one student, or of every student in a class. They show other lecturers' scores: office only. */
    public function reportCards(Request $request, ReportCard $cards): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required_without:class_id', 'nullable', 'string', 'max:30'],
            'class_id' => ['nullable', 'integer'],
            'year_level' => ['nullable', 'integer', 'min:1'],
            'semester' => ['nullable', 'integer', 'min:1'],
        ]);

        if ($classId = $data['class_id'] ?? null) {
            $class = AttendanceClass::query()->visibleTo($request->user())->findOrFail($classId);

            return response()->json(['data' => $cards->cards($class->students()->pluck('students.id')->all(), $class->year_level, $class->semester), 'terms' => []]);
        }

        // Newest registration first; the one that has classes wins (an ID may have several registrations).
        $students = Student::query()->withoutGlobalScope(Student::CLASS_ONLY_SCOPE)->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])->orderByDesc('id')->pluck('id');
        abort_if($students->isEmpty(), 404, 'No student with this ID.');
        foreach ($students as $id) {
            if ($terms = $cards->terms($id)) {
                $term = isset($data['year_level'], $data['semester']) ? $data : $terms[0];

                return response()->json(['data' => $cards->cards([$id], (int) $term['year_level'], (int) $term['semester']), 'terms' => $terms]);
            }
        }
        abort(404, 'This student is not in any class yet.');
    }

    private function sheet(AttendanceClass $class, EGrade $grades): array
    {
        $max = $class->gradeMax();

        return ['max' => $max, 'standard_max' => config('attendance.grade_max'), 'students' => $grades->rows($class), 'sample' => $grades->sample($max)];
    }

    private function authorizeClass(Request $request, AttendanceClass $class): void
    {
        abort_unless(AttendanceClass::query()->visibleTo($request->user())->whereKey($class->id)->exists(), 404);
    }
}
