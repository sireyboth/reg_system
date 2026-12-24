<?php

namespace App\Http\Controllers\Letters;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Letter;
use App\Models\LetterReissueRequest;
use App\Models\LookupOption;
use App\Models\CertificateRecord;
use App\Services\Letters\LetterExporter;
use App\Services\Letters\LetterImporter;
use App\Services\Letters\LetterIssuer;
use App\Services\Letters\LetterNumbering;
use App\Services\Letters\LetterReissue;
use App\Services\Letters\LetterRuleViolation;
use App\Services\Letters\LetterRules;
use App\Services\Letters\LetterSigner;
use App\Services\Letters\ProvisionalBuilder;
use App\Services\Letters\StatusBuilder;
use App\Services\Letters\TranscriptBuilder;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Outgoing Letters register: /api/letters. Letters are created (taking the next number), edited, marked
 * done or cancelled. There is deliberately no delete: a number, once taken, stays in the register.
 */
class LetterController extends Controller
{
    private const PER_PAGE = 50;

    public function __construct(
        private LetterNumbering $numbering,
        private LetterIssuer $issuer,
        private LetterRules $rules,
        private LetterReissue $reissue,
        private StatusBuilder $statusBuilder,
        private ProvisionalBuilder $provisionalBuilder,
    ) {}

    /** Relations every response needs (the chain of reissues and an open request). */
    private const WITH = ['campus', 'createdBy:id,name', 'replaces', 'replacedBy', 'pendingReissue.requestedBy:id,name'];

    public function index(Request $request): JsonResponse
    {
        $f = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'month' => ['nullable', 'date_format:Y-m'],
            'letter_type' => ['nullable', 'string', 'max:40'],
            // A document's tab: the letters of that type AND its copies (a copy is stored as type "Copy" + copy_of_type).
            'document' => ['nullable', 'string', 'max:40'],
            'status' => ['nullable', Rule::in(array_keys(config('students.letters.statuses')))],
            'campus_id' => ['nullable', 'integer'],
            'urgent' => ['nullable', 'boolean'],
            'certificate_record_id' => ['nullable', 'integer'],
            // One-time letters not linked to a certificate record (imported from the old sheet): they cannot count yet.
            'unlinked_one_time' => ['nullable', 'boolean'],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);
        $oneTime = $this->rules->oneTimeTypes();

        $letters = Letter::query()
            ->with(self::WITH)
            ->when($f['search'] ?? null, fn ($q, $s) => $this->search($q, trim($s)))
            ->when($f['month'] ?? null, function ($q, $month) {
                [$from, $to] = $this->monthRange($month);
                $q->where('created_at', '>=', $from)->where('created_at', '<', $to);
            })
            ->when($f['letter_type'] ?? null, fn ($q, $v) => $q->where('letter_type', $v))
            ->when($f['document'] ?? null, fn ($q, $v) => $q->where(fn ($w) => $w->where('letter_type', $v)->orWhere('copy_of_type', $v)))
            ->when($f['status'] ?? null, fn ($q, $v) => $q->where('status', $v))
            ->when($f['campus_id'] ?? null, fn ($q, $v) => $q->where('campus_id', $v))
            ->when($f['certificate_record_id'] ?? null, fn ($q, $v) => $q->where('certificate_record_id', $v))
            ->when(array_key_exists('urgent', $f) && $f['urgent'] !== null, fn ($q) => $q->where('urgent', $request->boolean('urgent')))
            ->when($request->boolean('unlinked_one_time'), fn ($q) => $q->whereNull('certificate_record_id')->whereIn('letter_type', $oneTime))
            ->orderByDesc('year')->orderByDesc('number')
            ->paginate(self::PER_PAGE);

        $types = $this->typeNames();
        $letters->getCollection()->transform(fn (Letter $l) => $this->present($l, $types));

        return response()->json([
            ...$letters->toArray(),
            'numbering' => $this->numberingInfo(),
            'unlinked_one_time' => Letter::query()->whereNull('certificate_record_id')->whereIn('letter_type', $oneTime)->count(),
        ]);
    }

    public function show(Letter $letter): JsonResponse
    {
        $letter->load([...self::WITH, 'reissueRequests.requestedBy:id,name', 'reissueRequests.decidedBy:id,name', 'reissueRequests.newLetter']);

        return response()->json(['data' => $this->present($letter, $this->typeNames(), true)]);
    }

    /**
     * Takes the next number and saves the letter in one transaction (see LetterIssuer). The person's details are read
     * from the certificate record into the letter's snapshot: they are never typed or written back from here.
     */
    public function store(Request $request): JsonResponse
    {
        [$data, $record] = $this->validated($request, true);

        // A reissue of a one-time document straight from Take number: needs the permission AND a reason. Without them a
        // second one-time document is refused with 422 inside the numbering transaction (LetterIssuer).
        $reissue = $request->validate([
            'reissue_reason' => ['nullable', Rule::in(array_keys(config('students.letters.reissue_reasons')))],
            'reissue_note' => ['nullable', 'string', 'max:1000'],
        ]);
        if (! empty($reissue['reissue_reason']) && ! $request->user()->hasPermission('letters.reissue_one_time')) {
            abort(403, 'You do not have permission to reissue a one-time document.');
        }
        $reissue = empty($reissue['reissue_reason']) ? null : ['reason' => $reissue['reissue_reason'], 'note' => $reissue['reissue_note'] ?? null];

        $letter = $this->issuer->issue($data, $record, $request->user()->id, reissue: $reissue);

        return $this->respond($letter, 201);
    }

    /**
     * Links an old letter (imported from the sheet, no certificate record) to a record chosen by staff. Never by name
     * matching: staff pick the record. The printed snapshot is not changed. A one-time letter that counts as issued is
     * refused when the record already has that document, so linking can never create a second one.
     */
    public function linkRecord(Request $request, Letter $letter): JsonResponse
    {
        $data = $request->validate(['certificate_record_id' => ['required', 'integer']]);
        $record = CertificateRecord::find($data['certificate_record_id']);
        if (! $record) {
            throw ValidationException::withMessages(['certificate_record_id' => ['Certificate record not found.']]);
        }

        DB::transaction(function () use ($letter, $record, $request) {
            $letter = Letter::withoutGlobalScopes()->whereKey($letter->id)->lockForUpdate()->firstOrFail();
            if ($letter->certificate_record_id) {
                throw ValidationException::withMessages(['certificate_record_id' => ['This letter is already linked to a certificate record.']]);
            }
            $counts = in_array($letter->status, config('students.letters.blocking_statuses'), true);
            if ($counts && $this->rules->isOneTime($letter->letter_type) && ($existing = $this->rules->issuedLetter($record->id, $letter->letter_type))) {
                throw ValidationException::withMessages(['certificate_record_id' => [
                    'This record already has one. '.$this->rules->alreadyIssuedMessage($existing),
                ]]);
            }
            $letter->update(['certificate_record_id' => $record->id, 'updated_by' => $request->user()->id]);
        });

        return $this->respond($letter);
    }

    /** Edits the details that do not change what the letter IS: type and student are fixed once a number is taken. */
    public function update(Request $request, Letter $letter): JsonResponse
    {
        $this->assertOpen($letter);
        $data = $request->validate([
            'recipient' => [$letter->certificate_record_id || $letter->student_id ? 'prohibited' : 'required', 'string', 'max:255'],
            'subject' => ['nullable', 'string', 'max:255'],
            'urgent' => ['sometimes', 'boolean'],
            'language' => ['nullable', Rule::in(array_keys(config('students.letters.languages')))],
            // Optional on edit, so an old imported letter without a signer can still be edited; both or neither.
            'signer_position' => ['nullable', 'required_with:signer_name', Rule::in(array_keys(config('students.letters.signer_positions')))],
            'signer_name' => ['nullable', 'required_with:signer_position', 'string', 'max:255'],
            'signer_name_kh' => ['nullable', 'string', 'max:255'],
            'note' => ['nullable', 'string', 'max:2000'],
            'issue_date' => ['nullable', 'date'],
            'printed_at' => ['nullable', 'date'],
        ]);
        $letter->update([...LetterSigner::withFixedNames($data), 'updated_by' => $request->user()->id]);

        return $this->respond($letter);
    }

    public function status(Request $request, Letter $letter): JsonResponse
    {
        $this->assertOpen($letter);
        $data = $request->validate(['status' => ['required', Rule::in(['in_progress', 'done'])]]);
        $letter->update(['status' => $data['status'], 'updated_by' => $request->user()->id]);

        return $this->respond($letter);
    }

    /** The number stays in the register as Cancelled and is never reused. */
    public function cancel(Request $request, Letter $letter): JsonResponse
    {
        $this->assertOpen($letter);
        if ($letter->status === 'done' && $this->rules->isOneTime($letter->letter_type)) {
            // Cancelling would free the student's one-time document without anyone approving it.
            throw ValidationException::withMessages(['status' => ['A Done '.($this->typeNames()[$letter->letter_type]['en'] ?? 'letter').' cannot be cancelled. Request a reissue instead.']]);
        }
        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
        $letter->update(['status' => 'cancelled', 'cancel_reason' => $data['reason'], 'cancelled_at' => now(), 'updated_by' => $request->user()->id]);

        return $this->respond($letter);
    }

    // ---- Official Transcript print ---------------------------------------------------------------------

    /** What the print page shows: the saved rows after the first print, otherwise the live ones. */
    public function transcript(Letter $letter, TranscriptBuilder $transcript): JsonResponse
    {
        $letter->load('certificateRecord');

        return response()->json(['data' => $transcript->view($letter)]);
    }

    /** Called when the page is printed: the first call saves the rows and the print date, later calls change nothing. */
    public function printTranscript(Request $request, Letter $letter, TranscriptBuilder $transcript): JsonResponse
    {
        $letter->load('certificateRecord');
        $transcript->freeze($letter, $request->user()->id);

        return response()->json(['data' => $transcript->view($letter->refresh()->load('certificateRecord'))]);
    }

    public function refreshTranscript(Request $request, Letter $letter, TranscriptBuilder $transcript): JsonResponse
    {
        $letter->load('certificateRecord');
        $transcript->refresh($letter, $request->user()->id);

        return response()->json(['data' => $transcript->view($letter->refresh()->load('certificateRecord'))]);
    }

    // ---- Student Status Certification print (same flow as the transcript) ----------------------------------

    /** What the page shows: the saved content after the first print, otherwise the live one. Corrections in the query preview. */
    public function statusCertification(Request $request, Letter $letter): JsonResponse
    {
        $letter->load('certificateRecord');

        return response()->json(['data' => $this->statusBuilder->view($letter, $this->statusCorrections($request))]);
    }

    /** Called when the page is printed: the first call saves the content and the print date, later calls change nothing. */
    public function printStatusCertification(Request $request, Letter $letter): JsonResponse
    {
        $letter->load('certificateRecord');
        $this->statusBuilder->freeze($letter, $request->user()->id, $this->statusCorrections($request));

        return response()->json(['data' => $this->statusBuilder->view($letter->refresh()->load('certificateRecord'))]);
    }

    public function refreshStatusCertification(Request $request, Letter $letter): JsonResponse
    {
        $letter->load('certificateRecord');
        $this->statusBuilder->refresh($letter, $request->user()->id, $this->statusCorrections($request));

        return response()->json(['data' => $this->statusBuilder->view($letter->refresh()->load('certificateRecord'))]);
    }

    /** The values staff typed over the page's defaults (lunar date, academic year, Khmer major, Khmer signer name). */
    private function statusCorrections(Request $request): array
    {
        return $request->validate(array_fill_keys(StatusBuilder::EDITABLE, ['nullable', 'string', 'max:255']));
    }

    // ---- Provisional Certificate print (Pro. Certificate-AA / BA; same flow as the status certification) ------

    public function provisional(Request $request, Letter $letter): JsonResponse
    {
        $letter->load('certificateRecord');

        return response()->json(['data' => $this->provisionalBuilder->view($letter, $this->provisionalCorrections($request))]);
    }

    /** The first call saves the content and the print date, later calls change nothing. */
    public function printProvisional(Request $request, Letter $letter): JsonResponse
    {
        $letter->load('certificateRecord');
        $this->provisionalBuilder->freeze($letter, $request->user()->id, $this->provisionalCorrections($request));

        return response()->json(['data' => $this->provisionalBuilder->view($letter->refresh()->load('certificateRecord'))]);
    }

    public function refreshProvisional(Request $request, Letter $letter): JsonResponse
    {
        $letter->load('certificateRecord');
        $this->provisionalBuilder->refresh($letter, $request->user()->id, $this->provisionalCorrections($request));

        return response()->json(['data' => $this->provisionalBuilder->view($letter->refresh()->load('certificateRecord'))]);
    }

    /**
     * The exam date typed on the print page is kept on the record as soon as it is entered, so reloading the page
     * before the first print does not lose it. A printed certificate keeps its saved content until refreshed.
     */
    public function saveExamDate(Request $request, Letter $letter): Response
    {
        $data = $request->validate(['exam_date' => ['required', 'date']]);
        $this->provisionalBuilder->assertPrintable($letter)->update([...$data, 'updated_by' => $request->user()->id]);

        return response()->noContent();
    }

    /** The values staff typed over the page's defaults (lunar date, Khmer major, exam date). */
    private function provisionalCorrections(Request $request): array
    {
        return $request->validate([
            ...array_fill_keys(ProvisionalBuilder::EDITABLE, ['nullable', 'string', 'max:255']),
            'exam_date' => ['nullable', 'date'],
        ]);
    }

    /** One letter's own history (the log row is filed under the student when there is one). */
    public function activity(Letter $letter): JsonResponse
    {
        $requestIds = $letter->reissueRequests()->pluck('id');
        $logs = ActivityLog::with('causer:id,name')
            ->where(fn ($q) => $q->where(fn ($q) => $q->where('record_type', 'Letter')->where('record_id', $letter->id))
                ->orWhere(fn ($q) => $q->where('record_type', 'LetterReissueRequest')->whereIn('record_id', $requestIds)))
            ->latest('id')->limit(100)->get()
            ->map(fn (ActivityLog $log) => [
                'id' => $log->id,
                'record_type' => $log->record_type,
                'event' => $log->event,
                'old' => $log->properties['old'] ?? null,
                'new' => $log->properties['new'] ?? null,
                'causer' => $log->causer?->name,
                'created_at' => $log->created_at?->toIso8601String(),
            ]);

        return response()->json(['data' => $logs]);
    }

    // ---- Reissue of one-time documents ---------------------------------------------------------------

    public function requestReissue(Request $request, Letter $letter): JsonResponse
    {
        $data = $request->validate([
            'reason' => ['required', Rule::in(array_keys(config('students.letters.reissue_reasons')))],
            'note' => ['nullable', 'string', 'max:1000'],
        ]);
        $this->reissue->request($letter, $data['reason'], $data['note'] ?? null, $request->user());

        return $this->respond($letter);
    }

    /** Creates the replacement letter (new number, fresh snapshot of the student's current record). */
    public function approveReissue(Request $request, LetterReissueRequest $reissueRequest): JsonResponse
    {
        Letter::findOrFail($reissueRequest->letter_id); // 404 for a letter of another campus
        $new = $this->reissue->approve($reissueRequest, $request->user());

        return $this->respond($new, 201);
    }

    public function rejectReissue(Request $request, LetterReissueRequest $reissueRequest): JsonResponse
    {
        $letter = Letter::findOrFail($reissueRequest->letter_id);
        $data = $request->validate(['reason' => ['required', 'string', 'max:255']]);
        $this->reissue->reject($reissueRequest, $request->user(), $data['reason']);

        return $this->respond($letter);
    }

    /**
     * Read-only preview for the take-number form: does this certificate record already have a one-time document of this type?
     * It takes no number and no lock. The real check still runs inside the locked transaction (LetterIssuer).
     */
    public function oneTimeCheck(Request $request): JsonResponse
    {
        $q = $request->validate([
            'certificate_record_id' => ['required', 'integer'],
            'letter_type' => ['required', 'string', 'max:40'],
            'copy_of_type' => ['nullable', 'string', 'max:40'],
        ]);
        $record = CertificateRecord::find($q['certificate_record_id']);
        if (! $record) {
            throw ValidationException::withMessages(['certificate_record_id' => ['Certificate record not found.']]);
        }

        try {
            $this->rules->assertCanIssue($record->id, $q['letter_type'], $q['copy_of_type'] ?? null);
        } catch (LetterRuleViolation $e) {
            $existing = $e->existing;

            return response()->json(['data' => [
                'blocked' => true,
                'code' => $e->reason,
                'message' => $e->getMessage(),
                'offer_copy' => $e->offerCopy,
                'existing' => $existing ? [
                    'reference' => $existing->reference(),
                    'issue_date' => ($existing->issue_date ?? $existing->created_at)?->toDateString(),
                    'letter_type' => $existing->letter_type,
                    'status' => $existing->status,
                ] : null,
            ]]);
        }

        return response()->json(['data' => ['blocked' => false]]);
    }

    // ---- Numbering setting -------------------------------------------------------------------------

    public function numbering(): JsonResponse
    {
        return response()->json(['data' => $this->numberingInfo()]);
    }

    /** The number a year starts from (switch-over from the sheet): the next letter gets this number. */
    public function setStart(Request $request): JsonResponse
    {
        $data = $request->validate([
            'year' => ['required', 'integer', 'between:2000,2099'],
            'start' => ['required', 'integer', 'between:1,99999'],
        ]);
        $this->numbering->setStart((int) $data['year'], (int) $data['start']);

        return response()->json(['data' => $this->numberingInfo((int) $data['year'])]);
    }

    // ---- Excel ----------------------------------------------------------------------------------------

    public function export(Request $request, LetterExporter $exporter): BinaryFileResponse
    {
        $data = $request->validate(['month' => ['required', 'date_format:Y-m']]);
        [$from, $to] = $this->monthRange($data['month']);
        $path = tempnam(sys_get_temp_dir(), 'letters').'.xlsx';
        $exporter->write($path, $from, $to);

        return response()->download($path, "outgoing-letters-{$data['month']}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    public function import(Request $request, LetterImporter $importer): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:20480', 'mimes:xlsx,csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
            'create_missing_types' => ['sometimes', 'boolean'],
        ]);

        @set_time_limit(300);
        $file = $request->file('file');
        $report = $importer->import(
            $file->getRealPath(), $file->getClientOriginalExtension(),
            $request->boolean('dry_run'), $request->boolean('create_missing_types'), $request->user()->id,
        );

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /** CSV with the old sheet's columns and one example row. */
    public function template(): StreamedResponse
    {
        return response()->streamDownload(function () {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // BOM: Excel shows Khmer correctly
            fputcsv($out, LetterExporter::HEADERS);
            fputcsv($out, ['1', '0001/26', 'Sok Dara', 'M', '0022909', 'B20', 'Computer Science', '', 'Science', 'Transcript', '012345678', '2026-01-05', '', 'Done', '100%', 'TK', 'KHMER']);
            fclose($out);
        }, 'outgoing-letters-template.csv', ['Content-Type' => 'text/csv']);
    }

    // ---- Helpers ----------------------------------------------------------------------------------------

    /** @return array{0: array<string, mixed>, 1: ?CertificateRecord} the letter's own fields, and the certificate record it is about */
    private function validated(Request $request, bool $creating): array
    {
        $copy = config('students.letters.copy_type');
        $type = fn () => Rule::exists('lookup_options', 'code')->where('type', 'letter_type');
        $campusIds = $request->user()->campusIds();

        $data = $request->validate([
            'letter_type' => ['required', 'string', $type()],
            'copy_of_type' => ['nullable', 'required_if:letter_type,'.$copy, 'string', $type(), Rule::notIn([$copy])],
            'certificate_record_id' => ['nullable', 'integer'],
            // A letter that is not about a certificate record needs someone to name.
            'recipient' => ['nullable', 'required_without:certificate_record_id', 'string', 'max:255'],
            'subject' => ['nullable', 'string', 'max:255'],
            'urgent' => ['sometimes', 'boolean'],
            'language' => ['nullable', Rule::in(array_keys(config('students.letters.languages')))],
            'signer_position' => ['required', Rule::in(array_keys(config('students.letters.signer_positions')))],
            'signer_name' => ['required', 'string', 'max:255'],
            'signer_name_kh' => ['nullable', 'string', 'max:255'],
            'status_year' => ['nullable', 'integer', 'min:1', 'max:10'],
            'campus_id' => ['nullable', 'integer', 'exists:campuses,id', ...($campusIds === null ? [] : [Rule::in($campusIds)])],
            'note' => ['nullable', 'string', 'max:2000'],
            'issue_date' => ['nullable', 'date'],
            'printed_at' => ['nullable', 'date'],
        ]);

        $record = null;
        if (! empty($data['certificate_record_id'])) {
            $record = CertificateRecord::find($data['certificate_record_id']);
            if (! $record) {
                throw ValidationException::withMessages(['certificate_record_id' => ['Certificate record not found.']]);
            }
        }
        // Certificates and one-time documents are about a certificate record: its details are the snapshot and the
        // one-time rule is counted per record.
        $needsRecord = $this->rules->isOneTime($data['letter_type']) || $this->rules->isCertificate($data['letter_type'], $data['copy_of_type'] ?? null);
        if (! $record && $needsRecord) {
            throw ValidationException::withMessages(['certificate_record_id' => ['Choose the certificate record this letter is for.']]);
        }
        if ($record) {
            $data['recipient'] = null; // the snapshot supplies the name
        }
        if (empty($data['campus_id'])) {
            throw ValidationException::withMessages(['campus_id' => ['Choose a campus.']]);
        }
        if ($data['letter_type'] !== $copy) {
            $data['copy_of_type'] = null;
        }
        // Status Certification: the year is checked (temporary current-year rule) BEFORE a number is taken.
        $data['status_year'] = $data['letter_type'] === 'status_certification' && $record
            ? $this->statusBuilder->resolveYear($record, $data['status_year'] ?? null)
            : null;
        $data['urgent'] ??= false;

        return [LetterSigner::withFixedNames($data), $record];
    }

    private function assertOpen(Letter $letter): void
    {
        $messages = [
            'cancelled' => 'A cancelled letter can no longer be changed. Its number stays in the register.',
            'replaced' => 'A replaced letter can no longer be changed. Its number stays in the register.',
            'reissue_pending' => 'This letter is waiting for a reissue decision and cannot be changed now.',
        ];
        if (isset($messages[$letter->status])) {
            throw ValidationException::withMessages(['status' => [$messages[$letter->status]]]);
        }
    }

    private function respond(Letter $letter, int $status = 200): JsonResponse
    {
        $letter->refresh()->load(self::WITH);

        return response()->json(['data' => $this->present($letter, $this->typeNames())], $status);
    }

    private function search(Builder $query, string $s): void
    {
        $query->where(function (Builder $q) use ($s) {
            // "1713" or "1713/26" finds by number; anything else by name or student ID.
            if (preg_match('/^(\d{1,6})(?:\s*\/\s*(\d{2}))?$/', $s, $m)) {
                $q->where(function (Builder $q) use ($m) {
                    $q->where('number', (int) $m[1]);
                    if (! empty($m[2])) {
                        $q->where('year', 2000 + (int) $m[2]);
                    }
                });
            }
            // The snapshot is what was printed, so that is what staff search.
            $q->orWhere('recipient', 'like', "%{$s}%")
                ->orWhere('snap_name_kh', 'like', "%{$s}%")
                ->orWhere('snap_student_code', 'like', "%{$s}%");
        });
    }

    /** First and last instant of a month in Cambodian time, as UTC (letters.created_at is stored in UTC). */
    private function monthRange(string $month): array
    {
        $start = CarbonImmutable::createFromFormat('Y-m-d H:i:s', "{$month}-01 00:00:00", config('students.letters.timezone'));

        return [$start->utc(), $start->addMonth()->utc()];
    }

    /** @return array<string, array{en: string, kh: ?string}> letter_type code => names (inactive types too: old letters keep them). */
    private function typeNames(): array
    {
        return LookupOption::where('type', 'letter_type')->get()
            ->mapWithKeys(fn ($o) => [$o->code => ['en' => $o->name_en, 'kh' => $o->name_kh]])->all();
    }

    private function numberingInfo(?int $year = null): array
    {
        $year ??= $this->numbering->currentYear();
        $last = $this->numbering->last($year);

        return ['year' => $year, 'last_number' => $last, 'next' => Letter::format($last + 1, $year), 'next_number' => $last + 1, 'signers' => $this->signers()];
    }

    /** The signing positions with the person each one fixes (null English name = typed on the letter). */
    private function signers(): array
    {
        $signers = [];
        foreach (config('students.letters.signer_positions') as $code => $position) {
            $signers[] = ['code' => $code, 'name_en' => $position['en'], 'name_kh' => $position['kh'], 'person_en' => $position['name_en'] ?? null, 'person_kh' => $position['name_kh'] ?? null];
        }

        return $signers;
    }

    private function present(Letter $l, array $types, bool $detail = false): array
    {
        return [
            'id' => $l->id,
            'year' => $l->year,
            'number' => $l->number,
            'reference' => $l->reference(),
            'letter_type' => $l->letter_type,
            'letter_type_name' => $types[$l->letter_type] ?? null,
            'copy_of_type' => $l->copy_of_type,
            'copy_of_name' => $types[$l->copy_of_type] ?? null,
            'student_id' => $l->student_id,
            'certificate_record_id' => $l->certificate_record_id,
            'person' => $l->person(),
            'recipient' => $l->recipient,
            'subject' => $l->subject,
            'urgent' => $l->urgent,
            'language' => $l->language,
            'signer_position' => $l->signer_position,
            'signer_position_name' => config("students.letters.signer_positions.{$l->signer_position}.en"),
            'signer_name' => $l->signer_name,
            'signer_name_kh' => $l->signer_name_kh,
            'status_year' => $l->status_year,
            'campus_id' => $l->campus_id,
            'campus' => $l->campus ? ['id' => $l->campus->id, 'code' => $l->campus->code, 'name_en' => $l->campus->name_en] : null,
            'note' => $l->note,
            'status' => $l->status,
            'cancel_reason' => $l->cancel_reason,
            'cancelled_at' => $l->cancelled_at?->toIso8601String(),
            'issue_date' => $l->issue_date?->toDateString(),
            'printed_at' => $l->printed_at?->toDateString(),
            'created_by' => $l->createdBy?->name,
            'created_at' => $l->created_at?->toIso8601String(),
            // The chain of reissues: old number -> new number.
            'replaces' => $l->replaces ? ['id' => $l->replaces->id, 'reference' => $l->replaces->reference()] : null,
            'replaced_by' => $l->replacedBy ? ['id' => $l->replacedBy->id, 'reference' => $l->replacedBy->reference()] : null,
            'pending_reissue' => $l->pendingReissue ? $this->presentRequest($l->pendingReissue) : null,
            'is_one_time' => $this->rules->isOneTime($l->letter_type),
            ...($detail ? ['reissue_requests' => $l->reissueRequests->map(fn ($r) => $this->presentRequest($r))->all()] : []),
        ];
    }

    private function presentRequest(LetterReissueRequest $r): array
    {
        return [
            'id' => $r->id,
            'reason' => $r->reason,
            'reason_name' => config("students.letters.reissue_reasons.{$r->reason}"),
            'note' => $r->note,
            'status' => $r->status,
            'requested_by_id' => $r->requested_by,
            'requested_by' => $r->requestedBy?->name,
            'requested_at' => $r->requested_at?->toIso8601String(),
            'decided_by' => $r->relationLoaded('decidedBy') ? $r->decidedBy?->name : null,
            'decided_at' => $r->decided_at?->toIso8601String(),
            'rejection_reason' => $r->rejection_reason,
            'new_letter' => $r->relationLoaded('newLetter') && $r->newLetter ? ['id' => $r->newLetter->id, 'reference' => $r->newLetter->reference()] : null,
        ];
    }
}
