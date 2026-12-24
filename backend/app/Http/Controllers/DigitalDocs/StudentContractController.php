<?php

namespace App\Http\Controllers\DigitalDocs;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Student;
use App\Models\StudentContract;
use App\Services\DigitalDocs\DigitalDocsExporter;
use App\Services\DigitalDocs\StaffAlerts;
use App\Services\DigitalDocs\StudentContracts;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Digital Docs > Contract (staff only). Staff pick a student; the student's details come from their
 * record, staff add the year, semester, the two texts and the score record, then print the contract.
 */
class StudentContractController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $this->filters($request);
        $base = $this->searched($filters);

        $page = $this->tab($base, $request->boolean('special'))
            ->with(['academicYear:id,code,name_en,name_kh', 'creator:id,name'])
            ->latest('id')
            ->paginate($filters['per_page'] ?? 20);

        return response()->json([
            'data' => $page->getCollection()->map(fn ($c) => $this->present($c)),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
            'counts' => [
                'total' => (clone $base)->count(),
                'this_month' => (clone $base)->where('contract_date', '>=', now()->startOfMonth()->toDateString())->count(),
                'special' => (clone $base)->where('is_special', true)->count(),
            ],
        ]);
    }

    /** The list as .xlsx, with the same tab and search as on screen. */
    public function export(Request $request, DigitalDocsExporter $exporter): BinaryFileResponse
    {
        $filters = $this->filters($request);
        $query = $this->tab($this->searched($filters), $request->boolean('special'))->latest('id');

        ActivityLog::record($request->user(), 'StudentContractExport', null, 'exported', ['new' => [
            'rows' => (clone $query)->count(),
            'filters' => array_filter(['special' => $request->boolean('special') ?: null, 'search' => $filters['search'] ?? null]),
        ]]);

        $path = tempnam(sys_get_temp_dir(), 'contracts').'.xlsx';
        $exporter->writeContracts($query, $path);

        return response()->download($path, 'contracts-'.now()->format('Y-m-d-His').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /**
     * The picked student as the form shows it, and the contracts their student ID already has (any
     * registration), so the form can say "already has one" before staff fill anything in.
     */
    public function student(Student $student): JsonResponse
    {
        $existing = $this->visible()->forStudentCode($student->student_code)->latest('id')->get(['id', 'reference', 'contract_date', 'is_special']);

        return response()->json(['data' => [
            'id' => $student->id,
            ...StudentContracts::snapshot($student),
            'phone' => $student->phone,
            'year_level' => $student->current_year_level,
            'semester' => $student->current_semester,
            'contracts' => $existing->map(fn ($c) => [
                'id' => $c->id,
                'reference' => $c->reference,
                'contract_date' => $c->contract_date->toDateString(),
                'is_special' => $c->is_special,
            ]),
        ]]);
    }

    public function store(Request $request, StudentContracts $service, StaffAlerts $alerts): JsonResponse
    {
        $data = $request->validate([
            'student_id' => ['required', 'integer'],
            'academic_year_id' => ['required', 'integer', 'exists:academic_years,id'],
            'year_level' => ['required', 'integer', 'between:1,'.config('students.max_year_level')],
            'semester' => ['required', 'integer', 'between:1,'.config('students.semesters_per_year')],
            'phone' => ['required', 'string', 'max:30', 'regex:/^[0-9+()\s-]{6,30}$/'],
            'contract_date' => ['required', 'date_format:Y-m-d'],
            'acknowledgement' => ['required', 'string', 'max:3000'],
            'promise' => ['required', 'string', 'max:3000'],
            'special_reason' => ['nullable', 'string', 'max:1000'],
            'score_record' => StudentContract::ATTACHMENT_RULES,
        ], [
            'phone.regex' => 'Enter a phone number (digits only).',
            'acknowledgement.required' => 'Write what the student acknowledges.',
            'promise.required' => 'Write what the student promises and agrees to.',
        ]);

        // Through the Student query, so the campus limit (CampusScope) applies.
        $student = Student::query()->findOrFail($data['student_id']);
        $data = array_merge($data, [
            'phone' => trim($data['phone']),
            'acknowledgement' => trim($data['acknowledgement']),
            'promise' => trim($data['promise']),
            'special_reason' => filled($data['special_reason'] ?? null) ? trim($data['special_reason']) : null,
        ]);

        try {
            $contract = $service->create($student, $data, $request->file('score_record'), $request->user()->id);
        } catch (\RuntimeException $e) {
            return response()->json(['message' => $e->getMessage()], 503);
        }

        if (! $contract) {
            throw ValidationException::withMessages([
                'special_reason' => 'This student already has a contract. To make another one, mark it as a special case and write the reason.',
            ]);
        }

        $alerts->contractMade($contract, $request->user()->name);

        return response()->json(['data' => $this->present($contract->load(['academicYear', 'creator:id,name']))], 201);
    }

    public function show(int $id): JsonResponse
    {
        return response()->json(['data' => $this->present($this->visible()->with(['academicYear', 'creator:id,name'])->findOrFail($id))]);
    }

    public function attachment(int $id, StudentContracts $service): StreamedResponse
    {
        return $service->attachmentResponse($this->visible()->findOrFail($id));
    }

    public function destroy(int $id, StudentContracts $service): JsonResponse
    {
        $service->delete($this->visible()->findOrFail($id));

        return response()->json(null, 204);
    }

    private function filters(Request $request): array
    {
        return $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'special' => ['nullable', 'boolean'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
    }

    /** Visible contracts matching the search (contract no., student ID or name). */
    private function searched(array $filters): Builder
    {
        return $this->visible()
            ->when($filters['search'] ?? null, fn ($q, $search) => $q->where(fn ($q) => $q
                ->where('reference', 'like', '%'.$search.'%')
                ->orWhereHas('student', fn ($s) => $s->withTrashed()->filter(['search' => $search]))));
    }

    /** "Special cases" tab, or all. */
    private function tab(Builder $query, bool $special): Builder
    {
        return (clone $query)->when($special, fn ($q) => $q->where('is_special', true));
    }

    /** Contracts of students this user may see: the campus limit (CampusScope) applies through the student. */
    private function visible(): Builder
    {
        return StudentContract::query()->whereHas('student', fn ($q) => $q->withTrashed());
    }

    private function present(StudentContract $c): array
    {
        $year = $c->academicYear;

        return [
            'id' => $c->id,
            'reference' => $c->reference,
            'student_id' => $c->student_id,
            'student' => $c->snapshot,
            'academic_year' => $year ? ['id' => $year->id, 'code' => $year->code, 'name_en' => $year->name_en, 'name_kh' => $year->name_kh] : null,
            'year_level' => $c->year_level,
            'semester' => $c->semester,
            'phone' => $c->phone,
            'contract_date' => $c->contract_date->toDateString(),
            'acknowledgement' => $c->acknowledgement,
            'promise' => $c->promise,
            'attachment' => $c->attachment_path ? [
                'name' => $c->attachment_name,
                'mime' => $c->attachment_mime,
                'size' => $c->attachment_size,
            ] : null,
            'is_special' => $c->is_special,
            'special_reason' => $c->special_reason,
            'created_by' => $c->creator?->name,
            'created_at' => $c->created_at?->toIso8601String(),
        ];
    }
}
