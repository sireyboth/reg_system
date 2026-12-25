<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceGrade;
use App\Models\Student;
use App\Services\Attendance\EGrade;
use App\Services\Attendance\EGradeExporter;
use App\Services\Attendance\ReportCard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** The E-Grade of a class (lecturers: their own classes) and the report cards (office only). */
class GradeController extends Controller
{
    public function index(Request $request, AttendanceClass $class, EGrade $grades): JsonResponse
    {
        $this->authorizeClass($request, $class);

        return response()->json(['data' => ['max' => config('attendance.grade_max'), 'students' => $grades->rows($class)]]);
    }

    /** One student's scores. Only the fields sent are changed; an empty attendance goes back to the counted one. */
    public function update(Request $request, AttendanceClass $class, int $student, EGrade $grades): JsonResponse
    {
        $this->authorizeClass($request, $class);
        abort_unless($class->students()->whereKey($student)->exists(), 422, 'This student is not on the class list.');
        $max = config('attendance.grade_max');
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

        return response()->json(['data' => ['id' => $student, ...$grades->result($counts["{$class->id}-{$student}"] ?? [], $grade->refresh())]]);
    }

    public function export(Request $request, AttendanceClass $class, EGradeExporter $exporter): BinaryFileResponse
    {
        $this->authorizeClass($request, $class);
        $path = tempnam(sys_get_temp_dir(), 'egrade');
        $exporter->write($class, $path);
        $name = 'e-grade-'.(preg_replace('/[^A-Za-z0-9]+/', '-', $class->subject) ?: 'class').'-'.$class->id.'.xlsx';

        return response()->download($path, $name, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])->deleteFileAfterSend();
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
        $students = Student::query()->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])->orderByDesc('id')->pluck('id');
        abort_if($students->isEmpty(), 404, 'No student with this ID.');
        foreach ($students as $id) {
            if ($terms = $cards->terms($id)) {
                $term = isset($data['year_level'], $data['semester']) ? $data : $terms[0];

                return response()->json(['data' => $cards->cards([$id], (int) $term['year_level'], (int) $term['semester']), 'terms' => $terms]);
            }
        }
        abort(404, 'This student is not in any class yet.');
    }

    private function authorizeClass(Request $request, AttendanceClass $class): void
    {
        abort_unless(AttendanceClass::query()->visibleTo($request->user())->whereKey($class->id)->exists(), 404);
    }
}
