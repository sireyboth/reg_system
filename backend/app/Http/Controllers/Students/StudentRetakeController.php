<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Resources\StudentBriefResource;
use App\Http\Resources\StudentRetakeResource;
use App\Models\Exam\ExamSubject;
use App\Models\Student;
use App\Models\StudentRetake;
use App\Services\Students\StudentCaseImporter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Retake & Add Subject: subjects a student retakes (failed) or adds, by year and semester.
 * Kept apart from the semester status lines, so none of it counts in the official reports.
 */
class StudentRetakeController extends Controller
{
    /** Students that have at least one retake / add line, with how many of each. */
    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'type' => ['nullable', Rule::in(array_keys(config('students.retake_types')))],
            'year_level' => ['nullable', 'integer', 'between:1,'.config('students.sheet_year_levels')],
            'with_batch_id' => ['nullable', 'integer'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        // Only "search" goes to Student::filter: its year_level filter means the student's current year.
        $lineFilter = function (Builder $q) use ($filters) {
            $q->when($filters['type'] ?? null, fn ($q, $type) => $q->where('type', $type))
                ->when($filters['year_level'] ?? null, fn ($q, $year) => $q->where('year_level', $year))
                ->when($filters['with_batch_id'] ?? null, fn ($q, $batch) => $q->where('with_batch_id', $batch));
        };

        $students = Student::query()
            ->filter(['search' => $filters['search'] ?? null])
            ->whereHas('retakes', $lineFilter)
            ->with(['major:id,name_en', 'batch:id,code,name_en'])
            ->withCount([
                'retakes as retake_count' => fn ($q) => $q->where('type', 'retake'),
                'retakes as add_count' => fn ($q) => $q->where('type', 'add'),
            ])
            ->orderBy('student_code')
            ->paginate($filters['per_page'] ?? 20);

        return StudentBriefResource::collection($students);
    }

    public function forStudent(Student $student): AnonymousResourceCollection
    {
        $lines = $student->retakes()
            ->with('withBatch:id,code,name_en')
            ->orderBy('year_level')->orderBy('semester')->orderBy('type')->orderBy('subject')
            ->get();

        return StudentRetakeResource::collection($lines);
    }

    /** One subject in one year, for semester 1, 2 or both (one line per semester). */
    public function store(Request $request, Student $student): JsonResponse
    {
        $data = $request->validate($this->rules() + [
            'semesters' => ['required', 'array', 'min:1'],
            'semesters.*' => ['integer', 'distinct', 'between:1,'.config('students.semesters_per_year')],
        ]);
        $subject = StudentRetake::normalizeSubject($data['subject']);

        foreach ($data['semesters'] as $semester) {
            $this->ensureNotDuplicate($student, $data['type'], $data['year_level'], (int) $semester, $subject);
        }

        $lines = DB::transaction(fn () => collect($data['semesters'])->sort()->map(
            fn ($semester) => $student->retakes()->create([
                ...$this->lineFields($data, $subject),
                'semester' => (int) $semester,
                'created_by' => $request->user()->id,
            ])
        ));

        return StudentRetakeResource::collection($lines->values()->each->load('withBatch:id,code,name_en'))
            ->response()->setStatusCode(201);
    }

    public function update(Request $request, Student $student, StudentRetake $retake): StudentRetakeResource
    {
        $data = $request->validate($this->rules() + [
            'semester' => ['required', 'integer', 'between:1,'.config('students.semesters_per_year')],
        ]);
        $subject = StudentRetake::normalizeSubject($data['subject']);

        $this->ensureNotDuplicate($student, $data['type'], $data['year_level'], $data['semester'], $subject, $retake->id);

        $retake->update([
            ...$this->lineFields($data, $subject),
            'semester' => $data['semester'],
            'updated_by' => $request->user()->id,
        ]);

        return new StudentRetakeResource($retake->load('withBatch:id,code,name_en'));
    }

    public function destroy(Student $student, StudentRetake $retake): JsonResponse
    {
        $retake->delete();

        return response()->json(['message' => 'Subject removed.']);
    }

    /**
     * The "Retake & Add Subject" sheet of the registration workbook. Send dry_run=1 first for the
     * preview, then the same file with dry_run=0 to save (same flow as the student import).
     */
    public function import(Request $request, StudentCaseImporter $importer): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:20480', 'extensions:xlsx,csv'],
            'dry_run' => ['required', 'boolean'],
            'with_batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'create_students' => ['sometimes', 'boolean'],
        ]);
        $file = $data['file'];

        // Registering students is the student import's job: it needs that permission too.
        $createStudents = $request->boolean('create_students');
        abort_if($createStudents && ! $request->user()->hasPermission('students.import'), 403,
            'You need the "Import students" permission to register students who are not in the list.');

        $report = $importer->importRetakes(
            $file->getRealPath(), $file->getClientOriginalExtension(), $request->boolean('dry_run'),
            $data['with_batch_id'] ?? null, $request->user()->id, $createStudents,
        );

        return response()->json($report->toArray(), $report->fatal ? 422 : 200);
    }

    /** Names to suggest while typing a subject: Exam Setup subjects plus ones already typed here. */
    public function subjects(): JsonResponse
    {
        $names = ExamSubject::query()->active()->pluck('name_en')
            ->merge(StudentRetake::query()->whereNotNull('subject')->distinct()->pluck('subject'))
            ->map(fn ($name) => StudentRetake::normalizeSubject($name))
            ->filter()
            ->unique(fn ($name) => mb_strtolower($name))
            ->sort(SORT_NATURAL | SORT_FLAG_CASE)
            ->values();

        return response()->json(['data' => $names]);
    }

    private function rules(): array
    {
        return [
            'type' => ['required', Rule::in(array_keys(config('students.retake_types')))],
            'year_level' => ['required', 'integer', 'between:1,'.config('students.sheet_year_levels')],
            'subject' => ['required', 'string', 'max:255'],
            'with_batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'note' => ['nullable', 'string', 'max:500'],
        ];
    }

    private function lineFields(array $data, string $subject): array
    {
        return [
            'type' => $data['type'],
            'year_level' => $data['year_level'],
            'subject' => $subject,
            'with_batch_id' => $data['with_batch_id'] ?? null,
            'note' => $data['note'] ?? null,
        ];
    }

    /**
     * The same subject cannot be listed twice for one student, type, year and semester.
     * Compared without case, so "Accounting" and "accounting" count as the same subject.
     */
    private function ensureNotDuplicate(Student $student, string $type, int $year, int $semester, string $subject, ?int $ignoreId = null): void
    {
        $exists = $student->retakes()
            ->where('type', $type)->where('year_level', $year)->where('semester', $semester)
            ->whereRaw('LOWER(subject) = ?', [mb_strtolower($subject)])
            ->when($ignoreId, fn ($q) => $q->whereKeyNot($ignoreId))
            ->exists();

        if ($exists) {
            $label = config("students.retake_types.$type.en");
            throw ValidationException::withMessages([
                'subject' => "\"$subject\" is already listed as $label for Year $year Semester $semester.",
            ]);
        }
    }
}
