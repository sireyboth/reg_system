<?php

namespace App\Http\Controllers\DigitalDocs;

use App\Http\Controllers\Controller;
use App\Http\Resources\PortalRegistrationResource;
use App\Http\Resources\StudentRequestResource;
use App\Models\ActivityLog;
use App\Models\StudentRequest;
use App\Services\DigitalDocs\DigitalDocsExporter;
use App\Services\DigitalDocs\StudentRequests;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Digital Docs, staff side: the requests students sent from /docs. Staff approve or reject each one
 * and type the name of who approved it. Approving does not change the student's status; the
 * registrar still records the drop out / leave on the student.
 */
class StudentRequestController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $this->filters($request);
        $status = $filters['status'] ?? StudentRequest::STATUS_PENDING;
        $base = $this->searched($filters);

        // Counts per status for the tabs, with the same type and search.
        $counts = (clone $base)->select('status', DB::raw('count(*) as total'))->groupBy('status')->pluck('total', 'status');

        $page = $this->ordered($base, $status)
            ->with(['student' => fn ($q) => $q->withTrashed()->with(PortalRegistrationResource::RELATIONS), 'decider:id,name'])
            ->paginate($filters['per_page'] ?? 20);

        return response()->json([
            'data' => $page->getCollection()->map(fn ($r) => (new StudentRequestResource($r))->forStaff()->resolve($request)),
            'meta' => [
                'current_page' => $page->currentPage(),
                'last_page' => $page->lastPage(),
                'per_page' => $page->perPage(),
                'total' => $page->total(),
            ],
            'counts' => collect(StudentRequest::STATUSES)->mapWithKeys(fn ($s) => [$s => (int) ($counts[$s] ?? 0)]),
        ]);
    }

    /** The list as .xlsx, with the same type, tab (status) and search as on screen. */
    public function export(Request $request, DigitalDocsExporter $exporter): BinaryFileResponse
    {
        $filters = $this->filters($request);
        $status = $filters['status'] ?? StudentRequest::STATUS_PENDING;
        $query = $this->ordered($this->searched($filters), $status);

        ActivityLog::record($request->user(), 'StudentRequestExport', null, 'exported', ['new' => [
            'rows' => (clone $query)->count(),
            'filters' => array_filter(['type' => $filters['type'] ?? null, 'status' => $status, 'search' => $filters['search'] ?? null]),
        ]]);

        $path = tempnam(sys_get_temp_dir(), 'requests').'.xlsx';
        $exporter->writeRequests($query, $path);
        $name = str_replace('_', '-', $filters['type'] ?? 'student').'-requests-'.now()->format('Y-m-d-His').'.xlsx';

        return response()->download($path, $name, ['Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'])->deleteFileAfterSend();
    }

    /** Approve or reject. Can be changed later; every change is kept in the student's Change log. */
    public function decide(Request $request, int $id): JsonResponse
    {
        $data = $request->validate([
            'status' => ['required', Rule::in([StudentRequest::STATUS_APPROVED, StudentRequest::STATUS_REJECTED])],
            'decided_by_name' => ['required', 'string', 'max:100'],
            'decision_note' => ['nullable', 'string', 'max:2000'],
        ], [
            'decided_by_name.required' => 'Type the name of who approved or rejected this request.',
        ]);

        $studentRequest = $this->visible()->findOrFail($id);
        $studentRequest->fill([
            'status' => $data['status'],
            'decided_by_name' => trim($data['decided_by_name']),
            'decision_note' => filled($data['decision_note'] ?? null) ? trim($data['decision_note']) : null,
            'decided_by' => $request->user()->id,
            'decided_at' => now(),
        ])->save();

        $studentRequest->load(['student' => fn ($q) => $q->withTrashed()->with(PortalRegistrationResource::RELATIONS), 'decider:id,name']);

        return response()->json(['data' => (new StudentRequestResource($studentRequest))->forStaff()->resolve($request)]);
    }

    public function attachment(int $id, StudentRequests $service): StreamedResponse
    {
        return $service->attachmentResponse($this->visible()->findOrFail($id));
    }

    private function filters(Request $request): array
    {
        return $request->validate([
            'type' => ['nullable', Rule::in(array_keys(StudentRequest::TYPES))],
            'status' => ['nullable', Rule::in([...StudentRequest::STATUSES, 'all'])],
            'search' => ['nullable', 'string', 'max:100'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
    }

    /** Visible requests of one type, matching the search (request no., student ID or name). */
    private function searched(array $filters): Builder
    {
        return $this->visible()
            ->when($filters['type'] ?? null, fn ($q, $type) => $q->where('type', $type))
            ->when($filters['search'] ?? null, fn ($q, $search) => $q->where(fn ($q) => $q
                ->where('reference', 'like', '%'.$search.'%')
                ->orWhereHas('student', fn ($s) => $s->withTrashed()->filter(['search' => $search]))));
    }

    /** One tab: waiting requests oldest first (first come, first served); decided ones newest first. */
    private function ordered(Builder $query, string $status): Builder
    {
        return (clone $query)
            ->when($status !== 'all', fn ($q) => $q->where('status', $status))
            ->when($status === StudentRequest::STATUS_PENDING, fn ($q) => $q->oldest('id'), fn ($q) => $q->latest('id'));
    }

    /** Requests of students this user may see: the campus limit (CampusScope) applies through the student. */
    private function visible(): Builder
    {
        return StudentRequest::query()->whereHas('student', fn ($q) => $q->withTrashed());
    }
}
