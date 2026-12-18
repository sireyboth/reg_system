<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Resources\StudentProblemResource;
use App\Models\Student;
use App\Models\StudentProblem;
use App\Services\Students\StudentCaseImporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Validation\Rule;

/** Student's Problem: a note about a student's case, open until someone marks it solved. Not counted in reports. */
class StudentProblemController extends Controller
{
    private const LIST_RELATIONS = ['student.major:id,name_en', 'student.batch:id,code,name_en', 'creator:id,name', 'solver:id,name'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'state' => ['nullable', Rule::in(['open', 'solved', 'all'])],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
        $state = $filters['state'] ?? 'open';

        // whereHas on Student keeps the campus limit (CampusScope) and leaves out deleted students.
        $problems = StudentProblem::query()
            ->whereHas('student', fn ($q) => $q->withoutTrashed()->filter(['search' => $filters['search'] ?? null]))
            ->when($state === 'open', fn ($q) => $q->whereNull('solved_at'))
            ->when($state === 'solved', fn ($q) => $q->whereNotNull('solved_at'))
            ->with(self::LIST_RELATIONS)
            ->latest('id')
            ->paginate($filters['per_page'] ?? 20);

        return StudentProblemResource::collection($problems);
    }

    /** The "Student's Problem" sheet of the registration workbook: dry_run=1 previews, dry_run=0 saves. */
    public function import(Request $request, StudentCaseImporter $importer): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:20480', 'extensions:xlsx,csv'],
            'dry_run' => ['required', 'boolean'],
            'create_students' => ['sometimes', 'boolean'],
        ]);
        $file = $data['file'];

        // Registering students is the student import's job: it needs that permission too.
        $createStudents = $request->boolean('create_students');
        abort_if($createStudents && ! $request->user()->hasPermission('students.import'), 403,
            'You need the "Import students" permission to register students who are not in the list.');

        $report = $importer->importProblems(
            $file->getRealPath(), $file->getClientOriginalExtension(), $request->boolean('dry_run'), $request->user()->id, $createStudents,
        );

        return response()->json($report->toArray(), $report->fatal ? 422 : 200);
    }

    public function forStudent(Student $student): AnonymousResourceCollection
    {
        return StudentProblemResource::collection($student->problems()->with(['creator:id,name', 'solver:id,name'])->get());
    }

    public function store(Request $request, Student $student): JsonResponse
    {
        $data = $request->validate(['note' => ['required', 'string', 'max:2000']]);

        $problem = $student->problems()->create([
            'note' => trim($data['note']),
            'created_by' => $request->user()->id,
        ]);

        return (new StudentProblemResource($problem->load(['creator:id,name', 'solver:id,name'])))
            ->response()->setStatusCode(201);
    }

    /** Change the note, and/or mark it solved (solved = true) or open again (solved = false). */
    public function update(Request $request, Student $student, StudentProblem $problem): StudentProblemResource
    {
        $data = $request->validate([
            'note' => ['sometimes', 'required', 'string', 'max:2000'],
            'solved' => ['sometimes', 'boolean'],
        ]);

        if (array_key_exists('note', $data)) {
            $problem->note = trim($data['note']);
        }
        if (array_key_exists('solved', $data) && $data['solved'] !== ($problem->solved_at !== null)) {
            $problem->solved_at = $data['solved'] ? now() : null;
            $problem->solved_by = $data['solved'] ? $request->user()->id : null;
        }
        $problem->updated_by = $request->user()->id;
        $problem->save();

        return new StudentProblemResource($problem->load(['creator:id,name', 'solver:id,name']));
    }

    public function destroy(Student $student, StudentProblem $problem): JsonResponse
    {
        $problem->delete();

        return response()->json(['message' => 'Problem deleted.']);
    }
}
