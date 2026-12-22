<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use App\Services\Exams\ExamCandidateImporter;
use App\Services\Exams\ExamImportTemplate;
use App\Services\Exams\ExamReports;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\UniqueConstraintViolationException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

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

    /** GET /exam-import-template  The student file layout, with Major / Subject / Lecturer / Batch drop-downs. */
    public function template(ExamImportTemplate $template): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'extpl');
        $template->write($path);

        return response()->download($path, 'exam-import-template.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** Students of the period with their subjects. Filters: search, batch, payment (paid | partial | none). */
    public function candidates(Request $request, ExamPeriod $period): JsonResponse
    {
        $filters = $request->validate($this->candidateFilterRules() + [
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'between:10,200'],
        ]);

        $page = $this->candidateQuery($period, $filters)->paginate($filters['per_page'] ?? 50);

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

    /**
     * GET /exam-periods/{period}/export/students: the payment list as Excel, one row per student x subject,
     * with the same filters as the screen, so it can be checked against the Customer Service invoices.
     */
    public function export(Request $request, ExamPeriod $period, ExamReports $reports): BinaryFileResponse
    {
        $filters = $request->validate($this->candidateFilterRules());

        $path = tempnam(sys_get_temp_dir(), 'cand');
        $reports->writeCandidatesXlsx($path, $period, $this->candidateQuery($period, $filters)->get());

        return response()->download($path, 'exam-students-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function candidateFilterRules(): array
    {
        return [
            'search' => ['nullable', 'string', 'max:100'],
            'batch' => ['nullable', 'string', 'max:60'],
            'payment' => ['nullable', 'in:paid,partial,none'],
        ];
    }

    /** Students of the period with their subjects loaded. Payment: paid = every subject paid, none = no subject paid. */
    private function candidateQuery(ExamPeriod $period, array $filters): Builder
    {
        $paid = fn ($q) => $q->where('is_paid', true);
        $unpaid = fn ($q) => $q->where('is_paid', false);

        return ExamCandidate::where('exam_period_id', $period->id)
            ->when($filters['search'] ?? null, fn ($q, $s) => $q->where(fn ($q) => $q
                ->where('student_code', 'like', "%{$s}%")->orWhere('full_name', 'like', "%{$s}%")->orWhere('phone', 'like', "%{$s}%")))
            ->when($filters['batch'] ?? null, fn ($q, $b) => $q->where('batch', $b))
            ->when(($filters['payment'] ?? null) === 'paid', fn ($q) => $q->whereDoesntHave('registrations', $unpaid))
            ->when(($filters['payment'] ?? null) === 'none', fn ($q) => $q->whereDoesntHave('registrations', $paid))
            ->when(($filters['payment'] ?? null) === 'partial', fn ($q) => $q->whereHas('registrations', $paid)->whereHas('registrations', $unpaid))
            ->with(['registrations' => fn ($q) => $q->with(['subject', 'lecturer', 'assignment'])])
            ->orderBy('student_code');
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

    /**
     * POST /exam-periods/{period}/registrations: add one student x subject by hand, for a student who
     * missed the import file. A Student ID already in this period gets the subject added (their details
     * are kept as they are); a new Student ID also needs a full name. Like an imported subject it
     * starts as not paid. The Student ID is matched exactly as typed, the same way the import matches it.
     */
    public function storeRegistration(Request $request, ExamPeriod $period): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'full_name' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],
            'major' => ['nullable', 'string', 'max:255'],
            'batch' => ['nullable', 'string', 'max:60'],
            'subject_id' => ['required', 'integer', 'exists:exam_subjects,id'],
            'lecturer_id' => ['nullable', 'integer', 'exists:lecturers,id'],
        ]);
        $code = trim($data['student_code']);

        try {
            $candidate = DB::transaction(function () use ($period, $data, $code, $request) {
                $candidate = ExamCandidate::where('exam_period_id', $period->id)->where('student_code', $code)->first();
                if (! $candidate) {
                    if (blank($data['full_name'] ?? null)) {
                        throw ValidationException::withMessages(['full_name' => 'Full name is required for a student not yet in this exam.']);
                    }
                    $candidate = ExamCandidate::create([
                        'exam_period_id' => $period->id,
                        'student_code' => $code,
                        'full_name' => trim($data['full_name']),
                        'phone' => $data['phone'] ?? null,
                        'major' => $data['major'] ?? null,
                        'batch' => $data['batch'] ?? null,
                    ]);
                } elseif ($candidate->registrations()->where('exam_subject_id', $data['subject_id'])->exists()) {
                    throw ValidationException::withMessages(['subject_id' => 'This student already has this subject in this exam.']);
                }

                $registration = ExamRegistration::create([
                    'exam_period_id' => $period->id,
                    'exam_candidate_id' => $candidate->id,
                    'exam_subject_id' => $data['subject_id'],
                    'lecturer_id' => $data['lecturer_id'] ?? null,
                    'is_paid' => false,
                ]);

                ActivityLog::create([
                    'subject_type' => (new ExamPeriod)->getMorphClass(),
                    'subject_id' => $period->id,
                    'record_type' => 'ExamRegistration',
                    'record_id' => $registration->id,
                    'event' => 'created',
                    'properties' => ['new' => ['student_code' => $code, 'exam_subject_id' => $registration->exam_subject_id]],
                    'causer_id' => $request->user()->id,
                    'created_at' => now(),
                ]);

                return $candidate;
            });
        } catch (UniqueConstraintViolationException) {
            // Someone else added the same student or subject at the same moment; the database keys stop the duplicate.
            throw ValidationException::withMessages(['subject_id' => 'This student and subject were just added by someone else. Refresh the list.']);
        }

        return response()->json(['data' => $this->candidate($candidate->fresh(['registrations.subject', 'registrations.lecturer', 'registrations.assignment']))], 201);
    }

    /**
     * PUT /exam-periods/{period}/candidates/{candidate}: correct a student's details (a typo in the
     * import file). Allowed after lock too: the printed lists and the public lookup read these
     * fields, so a wrong name or Student ID must be fixable. The Student ID is kept exactly as typed,
     * like the import, and stays unique within the period.
     */
    public function updateCandidate(Request $request, ExamPeriod $period, ExamCandidate $candidate): JsonResponse
    {
        abort_unless($candidate->exam_period_id === $period->id, 404);

        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30',
                Rule::unique('exam_candidates', 'student_code')->where('exam_period_id', $period->id)->ignore($candidate->id)],
            'full_name' => ['required', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],
            'major' => ['nullable', 'string', 'max:255'],
            'batch' => ['nullable', 'string', 'max:60'],
        ], ['student_code.unique' => 'Another student in this exam already has this Student ID.']);
        $data = array_map(fn ($v) => is_string($v) ? (trim($v) === '' ? null : trim($v)) : $v, $data);

        $candidate->fill($data);
        $changes = $candidate->getDirty();
        if ($changes) {
            try {
                DB::transaction(function () use ($candidate, $changes, $period, $request) {
                    $old = array_intersect_key($candidate->getOriginal(), $changes);
                    $candidate->save();
                    ActivityLog::create([
                        'subject_type' => (new ExamPeriod)->getMorphClass(),
                        'subject_id' => $period->id,
                        'record_type' => 'ExamCandidate',
                        'record_id' => $candidate->id,
                        'event' => 'updated',
                        'properties' => ['old' => $old, 'new' => $changes],
                        'causer_id' => $request->user()->id,
                        'created_at' => now(),
                    ]);
                });
            } catch (UniqueConstraintViolationException) {
                // Someone saved the same Student ID at the same moment; the database key stops the duplicate.
                throw ValidationException::withMessages(['student_code' => 'Another student in this exam already has this Student ID.']);
            }
        }

        return response()->json(['data' => $this->candidate($candidate->fresh(['registrations.subject', 'registrations.lecturer', 'registrations.assignment']))]);
    }

    /**
     * DELETE /exam-periods/{period}/candidates/{candidate}: remove a student and all their subjects
     * (imported by mistake). Refused while any subject has a seat, same as removing one subject.
     */
    public function destroyCandidate(Request $request, ExamPeriod $period, ExamCandidate $candidate): JsonResponse
    {
        abort_unless($candidate->exam_period_id === $period->id, 404);
        abort_if($candidate->registrations()->whereHas('assignment')->exists(), 422,
            'This student has a subject in the schedule. Remove it from the schedule first.');

        DB::transaction(function () use ($candidate, $period, $request) {
            ActivityLog::create([
                'subject_type' => (new ExamPeriod)->getMorphClass(),
                'subject_id' => $period->id,
                'record_type' => 'ExamCandidate',
                'record_id' => $candidate->id,
                'event' => 'deleted',
                'properties' => ['old' => $candidate->only(['student_code', 'full_name', 'phone', 'major', 'batch'])
                    + ['subjects' => $candidate->registrations()->count()]],
                'causer_id' => $request->user()->id,
                'created_at' => now(),
            ]);
            $candidate->registrations()->delete();
            $candidate->delete();
        });

        return response()->json(['message' => 'Deleted.']);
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
