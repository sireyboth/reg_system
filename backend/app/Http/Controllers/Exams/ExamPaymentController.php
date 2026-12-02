<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use App\Services\Exams\ExamCandidateImporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * The exam student file import and payment verification (Paid / No per subject).
 */
class ExamPaymentController extends Controller
{
    /**
     * POST /exam-periods/{period}/import  file, dry_run, mappings (JSON: {"lecturer|name": id | "new"}).
     * Send dry_run=1 for the review screen, then the same file with the chosen mappings and dry_run=0.
     */
    public function import(Request $request, ExamPeriod $period, ExamCandidateImporter $importer): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:20480', 'mimes:xlsx,csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
            'mappings' => ['nullable', 'json'],
        ]);

        $mappings = json_decode($request->input('mappings') ?: '{}', true) ?: [];
        // id of an existing record, "new", or "as:<kind>|<name>" (same as another new name in the file)
        $mappings = array_filter($mappings, fn ($v) => $v === 'new' || is_int($v) || ctype_digit((string) $v)
            || (is_string($v) && str_starts_with($v, 'as:')));

        $file = $request->file('file');
        $report = $importer->import($period, $file->getRealPath(), $file->getClientOriginalExtension(),
            $file->getClientOriginalName(), $request->boolean('dry_run'), $mappings, $request->user()->id);

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /** Students of the period with their subjects. Filters: search, batch, payment (paid | partial | none). */
    public function candidates(Request $request, ExamPeriod $period): JsonResponse
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'batch' => ['nullable', 'string', 'max:60'],
            'payment' => ['nullable', 'in:paid,partial,none'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:10,200'],
        ]);

        $paid = fn ($q) => $q->where('is_paid', true);
        $unpaid = fn ($q) => $q->where('is_paid', false);

        $page = ExamCandidate::where('exam_period_id', $period->id)
            ->when($filters['search'] ?? null, fn ($q, $s) => $q->where(fn ($q) => $q
                ->where('student_code', 'like', "%{$s}%")->orWhere('full_name', 'like', "%{$s}%")->orWhere('phone', 'like', "%{$s}%")))
            ->when($filters['batch'] ?? null, fn ($q, $b) => $q->where('batch', $b))
            ->when(($filters['payment'] ?? null) === 'paid', fn ($q) => $q->whereDoesntHave('registrations', $unpaid))
            ->when(($filters['payment'] ?? null) === 'none', fn ($q) => $q->whereDoesntHave('registrations', $paid))
            ->when(($filters['payment'] ?? null) === 'partial', fn ($q) => $q->whereHas('registrations', $paid)->whereHas('registrations', $unpaid))
            ->with(['registrations' => fn ($q) => $q->with(['subject', 'lecturer', 'assignment'])])
            ->orderBy('student_code')
            ->paginate($filters['per_page'] ?? 50);

        return response()->json([
            'data' => collect($page->items())->map(fn (ExamCandidate $c) => $this->candidate($c))->values(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'batches' => ExamCandidate::where('exam_period_id', $period->id)->whereNotNull('batch')->distinct()->orderBy('batch')->pluck('batch'),
            'totals' => [
                'students' => ExamCandidate::where('exam_period_id', $period->id)->count(),
                'registrations' => ExamRegistration::where('exam_period_id', $period->id)->count(),
                'paid' => ExamRegistration::where('exam_period_id', $period->id)->where('is_paid', true)->count(),
            ],
        ]);
    }

    /** Mark one subject Paid or No. A subject that already has a seat cannot be set back to No. */
    public function setPayment(Request $request, ExamPeriod $period, ExamRegistration $registration): JsonResponse
    {
        abort_unless($registration->exam_period_id === $period->id, 404);
        $isPaid = $request->validate(['is_paid' => ['required', 'boolean']])['is_paid'];

        $this->changePayment($registration, $isPaid, $request->user()->id);

        return response()->json(['data' => $this->candidate($registration->candidate->fresh(['registrations.subject', 'registrations.lecturer', 'registrations.assignment']))]);
    }

    /** Mark every subject of one student Paid. */
    public function payAll(Request $request, ExamPeriod $period, ExamCandidate $candidate): JsonResponse
    {
        abort_unless($candidate->exam_period_id === $period->id, 404);

        DB::transaction(function () use ($candidate, $request) {
            foreach ($candidate->registrations()->where('is_paid', false)->get() as $registration) {
                $this->changePayment($registration, true, $request->user()->id);
            }
        });

        return response()->json(['data' => $this->candidate($candidate->fresh(['registrations.subject', 'registrations.lecturer', 'registrations.assignment']))]);
    }

    /** Remove a subject imported by mistake. Not allowed once it has a seat. */
    public function destroyRegistration(ExamPeriod $period, ExamRegistration $registration): JsonResponse
    {
        abort_unless($registration->exam_period_id === $period->id, 404);
        abort_if($registration->assignment()->exists(), 422, 'This subject is in the schedule. Remove it from the schedule first.');

        DB::transaction(function () use ($registration) {
            $candidate = $registration->candidate;
            $registration->delete();
            if (! $candidate->registrations()->exists()) {
                $candidate->delete();
            }
        });

        return response()->json(['message' => 'Deleted.']);
    }

    private function changePayment(ExamRegistration $registration, bool $isPaid, int $userId): void
    {
        if ($registration->is_paid === $isPaid) {
            return;
        }
        if (! $isPaid && $registration->assignment()->exists()) {
            abort(422, 'This subject already has a seat in the schedule. Remove it from the schedule before marking it as not paid.');
        }

        $registration->update(['is_paid' => $isPaid, 'paid_marked_at' => now(), 'paid_marked_by' => $userId]);

        ActivityLog::create([
            'subject_type' => (new ExamPeriod)->getMorphClass(),
            'subject_id' => $registration->exam_period_id,
            'record_type' => 'ExamRegistration',
            'record_id' => $registration->id,
            'event' => 'updated',
            'properties' => ['old' => ['is_paid' => ! $isPaid], 'new' => ['is_paid' => $isPaid]],
            'causer_id' => $userId,
            'created_at' => now(),
        ]);
    }

    private function candidate(ExamCandidate $c): array
    {
        $registrations = $c->registrations->sortBy(fn ($r) => mb_strtolower($r->subject->name_en))->values();

        return [
            'id' => $c->id,
            'student_code' => $c->student_code,
            'full_name' => $c->full_name,
            'phone' => $c->phone,
            'major' => $c->major,
            'batch' => $c->batch,
            'total' => $registrations->count(),
            'paid' => $registrations->where('is_paid', true)->count(),
            'subjects' => $registrations->map(fn (ExamRegistration $r) => [
                'registration_id' => $r->id,
                'subject' => $r->subject->name_en,
                'lecturer' => $r->lecturer?->name_en,
                'is_paid' => $r->is_paid,
                'paid_marked_at' => $r->paid_marked_at?->toIso8601String(),
                'scheduled' => $r->assignment !== null,
            ]),
        ];
    }
}
