<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Models\CurriculumSubject;
use App\Models\Student;
use App\Models\StudentSubjectResult;
use App\Services\Grading\GradingService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use InvalidArgumentException;

/**
 * Subject scores of one student: /api/students/{student}/scores. All grading rules are in GradingService;
 * this controller validates input, saves attempts and shapes the response. Every change is logged against
 * the student (Change log tab) by the StudentSubjectResult model.
 */
class StudentScoreController extends Controller
{
    public function __construct(private GradingService $grading) {}

    /** One semester's grid (subjects in display order with the latest result and every attempt) plus totals. */
    public function show(Request $request, Student $student): JsonResponse
    {
        $semesterNo = $this->semesterNo($request->validate(['semester' => ['nullable', 'integer', $this->semesterRule()]])['semester'] ?? 1);

        $subjects = $this->grading->subjectsFor($student, $semesterNo);
        $attempts = StudentSubjectResult::where('student_id', $student->id)
            ->whereIn('subject_id', $subjects->pluck('id'))->orderBy('attempt_no')->get()->groupBy('subject_id');

        return response()->json(['data' => [
            'semester_no' => $semesterNo,
            'semesters' => $this->semesterList($student),
            'special_codes' => $this->grading->specialCodes(),
            'subjects' => $subjects->map(function (CurriculumSubject $subject) use ($attempts) {
                $history = $attempts->get($subject->id, collect());
                $latest = $history->last();

                return [
                    'id' => $subject->id,
                    'code' => $subject->code,
                    'name_en' => $subject->name_en,
                    'name_kh' => $subject->name_kh,
                    'credits' => $subject->credits,
                    'is_special' => $subject->is_special,
                    'result' => $latest ? $this->resultArray($latest) : null,
                    'attempts' => $history->map(fn ($a) => $this->resultArray($a))->values(),
                    'can_retake' => $this->grading->canRetake($latest),
                ];
            })->values(),
            'summary' => $this->grading->summary($student),
        ]]);
    }

    /** Totals for the typed values, so the registrar can compare with the source before saving. Saves nothing. */
    public function preview(Request $request, Student $student): JsonResponse
    {
        [$semesterNo, $outcomes] = $this->readRows($request, $student);
        $latest = $this->grading->latestResults($student);

        // The typed row wins; a subject missing from the request keeps its stored result.
        $resultOf = fn (CurriculumSubject $s) => array_key_exists($s->id, $outcomes) ? $outcomes[$s->id]['result'] : $latest->get($s->id);
        $entries = $this->grading->subjectsFor($student)->map(fn ($s) => ['subject' => $s, 'result' => $resultOf($s)]);

        return response()->json(['data' => [
            // What each typed row will be graded as, so the grid can show letters before saving.
            'rows' => collect($outcomes)->map(fn ($o, $subjectId) => [
                'subject_id' => $subjectId, 'letter' => $o['result']?->letter, 'grade_point' => $o['result']?->grade_point,
            ])->values(),
            'semester' => $this->grading->totals($entries->filter(fn ($e) => $e['subject']->semester_no === $semesterNo)),
            // Cumulative as it would be after saving: this semester as typed, the others as stored.
            'cumulative' => $this->grading->totals($entries),
        ]]);
    }

    /** Saves the whole semester grid. A blank row clears that subject's latest attempt. */
    public function save(Request $request, Student $student): JsonResponse
    {
        [$semesterNo, $outcomes] = $this->readRows($request, $student);
        $userId = $request->user()->id;
        $latest = $this->grading->latestResults($student);

        DB::transaction(function () use ($outcomes, $latest, $student, $userId) {
            foreach ($outcomes as $subjectId => $outcome) {
                $current = $latest->get($subjectId);
                $values = $outcome['values'];

                if ($values === null) {
                    $current?->delete();
                } elseif (! $current) {
                    $student->subjectResults()->create([...$values, 'subject_id' => $subjectId, 'attempt_no' => 1, 'created_by' => $userId, 'updated_by' => $userId]);
                } else {
                    // Correcting the current attempt. Unchanged rows are skipped so the log stays meaningful.
                    $current->fill([...$values, 'updated_by' => $userId]);
                    if ($current->isDirty(array_keys($values))) {
                        $current->save();
                    }
                }
            }
        });

        return $this->show($request->merge(['semester' => $semesterNo]), $student);
    }

    /** A new attempt at a failed subject. The earlier attempts stay in the history. */
    public function retake(Request $request, Student $student): JsonResponse
    {
        $data = $request->validate([
            'subject_id' => ['required', 'integer'],
            'score' => ['nullable', 'numeric', 'between:0,100'],
            'special_code' => ['nullable', 'string', Rule::in($this->grading->specialCodes())],
            'credits' => ['nullable', 'numeric', 'between:0,30'],
        ]);

        $subject = $this->grading->subjectsFor($student)->firstWhere('id', (int) $data['subject_id']);
        if (! $subject) {
            throw ValidationException::withMessages(['subject_id' => ['This subject is not in the student\'s curriculum.']]);
        }

        $latest = $this->grading->latestResults($student)->get($subject->id);
        if (! $this->grading->canRetake($latest)) {
            throw ValidationException::withMessages(['subject_id' => ['Only a failed subject can be retaken.']]);
        }

        $values = $this->values($data, $subject, 'score');
        $userId = $request->user()->id;
        $student->subjectResults()->create([...$values, 'subject_id' => $subject->id, 'attempt_no' => $latest->attempt_no + 1, 'created_by' => $userId, 'updated_by' => $userId]);

        return $this->show($request->merge(['semester' => $subject->semester_no]), $student);
    }

    // ---- Helpers ----------------------------------------------------------------------------------

    /**
     * Validates the grid rows. Returns the semester number and, for each submitted subject,
     * ['values' => columns to store (null for a blank row), 'result' => unsaved model used for the totals].
     * Subjects missing from the request are not touched.
     *
     * @return array{0: int, 1: array<int, array{values: ?array, result: ?StudentSubjectResult}>}
     */
    private function readRows(Request $request, Student $student): array
    {
        $data = $request->validate([
            'semester' => ['required', 'integer', $this->semesterRule()],
            'rows' => ['required', 'array', 'max:100'],
            'rows.*.subject_id' => ['required', 'integer', 'distinct'],
            'rows.*.score' => ['nullable', 'numeric', 'between:0,100'],
            'rows.*.special_code' => ['nullable', 'string', Rule::in($this->grading->specialCodes())],
            'rows.*.credits' => ['nullable', 'numeric', 'between:0,30'],
        ]);

        $semesterNo = (int) $data['semester'];
        $subjects = $this->grading->subjectsFor($student, $semesterNo)->keyBy('id');
        $outcomes = [];

        foreach ($data['rows'] as $i => $row) {
            $subject = $subjects->get((int) $row['subject_id']);
            if (! $subject) {
                throw ValidationException::withMessages(["rows.{$i}.subject_id" => ['This subject is not in this semester of the student\'s curriculum.']]);
            }

            if (($row['score'] ?? null) === null && ($row['special_code'] ?? null) === null) {
                $outcomes[$subject->id] = ['values' => null, 'result' => null];

                continue;
            }

            $values = $this->values($row, $subject, "rows.{$i}.score");
            $outcomes[$subject->id] = ['values' => $values, 'result' => new StudentSubjectResult($values)];
        }

        return [$semesterNo, $outcomes];
    }

    /** Columns to store for a typed score / code; the letter and grade point come from the service. */
    private function values(array $row, CurriculumSubject $subject, string $errorKey): array
    {
        try {
            $values = $this->grading->result($row['score'] ?? null, $row['special_code'] ?? null);
        } catch (InvalidArgumentException $e) {
            throw ValidationException::withMessages([$errorKey => [$e->getMessage()]]);
        }

        // Special subjects (internship, thesis...) have their credits typed by hand for each student.
        $credits = $subject->is_special ? ($row['credits'] ?? null) : null;
        if ($subject->is_special && $values['score'] !== null && $credits === null) {
            throw ValidationException::withMessages([$errorKey => ["{$subject->code} is a special subject: type its credits."]]);
        }

        return [...$values, 'credits' => $credits === null ? null : (float) $credits];
    }

    private function resultArray(StudentSubjectResult $r): array
    {
        return [
            'id' => $r->id,
            'attempt_no' => $r->attempt_no,
            'score' => $r->score,
            'special_code' => $r->special_code,
            'letter' => $r->letter,
            'grade_point' => $r->grade_point,
            'credits' => $r->credits,
            'status' => $this->grading->status($r),
            'updated_at' => $r->updated_at?->toIso8601String(),
        ];
    }

    /** Semesters that have subjects for this student, for the semester picker. */
    private function semesterList(Student $student): array
    {
        return $this->grading->subjectsFor($student)->groupBy('semester_no')->map(fn ($g, $no) => [
            'semester_no' => (int) $no,
            'label' => CurriculumSubject::semesterLabel((int) $no),
            'subjects' => $g->count(),
        ])->sortKeys()->values()->all();
    }

    private function semesterRule(): string
    {
        return 'between:1,'.config('students.grading.max_semester_no');
    }

    private function semesterNo(mixed $value): int
    {
        return (int) $value;
    }
}
