<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Students\StudentController;
use App\Http\Resources\IdCardResource;
use App\Models\ActivityLog;
use App\Models\Student;
use App\Services\IdCards\CardValidity;
use App\Services\IdCards\IdCardExporter;
use App\Services\IdCards\PhotoUploadWindow;
use App\Services\IdCards\PortalSignIns;
use App\Services\Students\StudentPhotos;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Carbon;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Facades\Storage;
use Symfony\Component\HttpFoundation\BinaryFileResponse;
use Symfony\Component\HttpFoundation\StreamedResponse;
use Illuminate\Validation\Rule;

/** Staff side of ID cards. Routes are guarded by permission:id-cards.* in routes/api.php. */
class IdCardController extends Controller
{
    /** Most cards one print run may contain. */
    private const MAX_CARDS = 500;

    /** Columns the table can sort by. */
    private const SORTABLE = ['student_code', 'name_en', 'name_kh', 'photo_uploaded_at'];

    /**
     * Students matching the same filters as the student list (faculty, major, shift, batch, year,
     * search by student ID...). `per_page` up to 500 lets "by academic setup" load a whole class.
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            ...$this->filterRules(),
            'per_page' => ['nullable', 'integer', 'min:1', 'max:'.self::MAX_CARDS],
        ]);

        $students = $this->query($request, $filters)
            ->with(Student::ID_CARD_RELATIONS)
            ->paginate($filters['per_page'] ?? 20);

        return IdCardResource::collection($students);
    }

    /** The same students as the list (filters, or the ticked `ids`), as .xlsx. */
    public function export(Request $request, IdCardExporter $exporter): BinaryFileResponse
    {
        $filters = $request->validate($this->filterRules());

        $query = $this->query($request, $filters);
        ActivityLog::record($request->user(), 'IdCardExport', null, 'exported', ['new' => [
            'rows' => (clone $query)->count(),
            // The ticked students' ids can be hundreds long; the row count says enough.
            'filters' => array_filter(array_diff_key($filters, ['ids' => true]), fn ($v) => $v !== null && $v !== '' && $v !== []),
        ]]);

        $path = tempnam(sys_get_temp_dir(), 'id-cards').'.xlsx';
        $exporter->write($query, $path);

        return response()->download($path, 'id-cards-'.now()->format('Y-m-d-His').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /**
     * The photo file through the API, so the browser may read its pixels (CORS) when it builds a PDF.
     * The public /storage URL has no CORS headers.
     */
    public function photo(Student $student): StreamedResponse
    {
        abort_unless($student->photo_path && StudentPhotos::disk()->exists($student->photo_path), 404, 'This student has no photo.');

        return StudentPhotos::disk()->response($student->photo_path, null, ['Cache-Control' => 'private, max-age=300']);
    }

    private function filterRules(): array
    {
        return [
            ...StudentController::filterRules(),
            'has_photo' => ['nullable', 'boolean'],
            // Photo submitted from / before these instants: the frontend turns the picked days into the
            // start of the first day and the start of the day after the last one, in the user's time zone.
            'uploaded_from' => ['nullable', 'date'],
            'uploaded_to' => ['nullable', 'date'],
            // Valid / invalid card (CardValidity): dropped-out or deferred students are invalid.
            'card_valid' => ['nullable', 'boolean'],
            'ids' => ['nullable', 'array', 'max:'.self::MAX_CARDS],
            'ids.*' => ['integer'],
            'sort' => ['nullable', Rule::in(self::SORTABLE)],
            'direction' => ['nullable', Rule::in(['asc', 'desc'])],
        ];
    }

    private function query(Request $request, array $filters): Builder
    {
        return CardValidity::withCurrentStatus(Student::query())
            ->filter($filters)
            ->when($filters['ids'] ?? null, fn ($q, $ids) => $q->whereIn('id', $ids))
            ->when($request->filled('has_photo'), fn ($q) => $request->boolean('has_photo')
                ? $q->whereNotNull('photo_path')
                : $q->whereNull('photo_path'))
            ->when($filters['uploaded_from'] ?? null, fn ($q, $from) => $q->where('photo_uploaded_at', '>=', Carbon::parse($from)->utc()))
            ->when($filters['uploaded_to'] ?? null, fn ($q, $to) => $q->where('photo_uploaded_at', '<', Carbon::parse($to)->utc()))
            ->when($request->filled('card_valid'), fn ($q) => CardValidity::filter($q, $request->boolean('card_valid')))
            ->when($filters['sort'] ?? null, fn ($q, $sort) => $q->orderBy($sort, $filters['direction'] ?? 'asc'))
            ->orderBy('student_code')->orderBy('id');
    }

    /** Whether students may upload photos on the public portal (PhotoUploadWindow). */
    public function settings(): JsonResponse
    {
        return response()->json(['data' => PhotoUploadWindow::state()]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $data = $request->validate([
            'student_uploads_open' => ['required', 'boolean'],
            // Optional collection period. A field that is not sent keeps its saved value; null clears it.
            'opens_at' => ['sometimes', 'nullable', 'date'],
            'closes_at' => ['sometimes', 'nullable', 'date', Rule::when($request->filled('opens_at'), 'after:opens_at')],
        ], [
            'closes_at.after' => 'The closing date must be after the opening date.',
        ]);

        $old = PhotoUploadWindow::state();
        $date = fn (string $key) => array_key_exists($key, $data)
            ? ($data[$key] ? Carbon::parse($data[$key])->utc() : null)
            : ($old[$key] ? Carbon::parse($old[$key]) : null);
        $new = [
            'student_uploads_open' => (bool) $data['student_uploads_open'],
            'opens_at' => $date('opens_at')?->toIso8601String(),
            'closes_at' => $date('closes_at')?->toIso8601String(),
        ];
        $before = array_intersect_key($old, $new);

        if ($new != $before) {
            PhotoUploadWindow::set($new['student_uploads_open'], $date('opens_at'), $date('closes_at'), $request->user());
            ActivityLog::record($request->user(), 'IdCardSettings', null, 'updated', ['old' => $before, 'new' => $new]);
        }

        return $this->settings();
    }

    public function show(Student $student): IdCardResource
    {
        return new IdCardResource($student->load(Student::ID_CARD_RELATIONS));
    }

    public function uploadPhoto(Request $request, Student $student, StudentPhotos $photos): IdCardResource
    {
        $request->validate(['photo' => PublicPhotoController::PHOTO_RULES]);
        abort_unless($photos->store($student, $request->file('photo')), 503, 'The photo could not be saved. Please try again in a moment.');

        return new IdCardResource($student->refresh()->load(Student::ID_CARD_RELATIONS));
    }

    /**
     * Special case: lets this one student upload a photo on the portal until `until`, even while uploads
     * are closed, outside the dates or during their 24-hour wait. One upload uses it up. `until` null cancels it.
     */
    public function uploadPass(Request $request, Student $student): IdCardResource
    {
        $data = $request->validate([
            'until' => ['present', 'nullable', 'date', 'after:now', 'before:'.now()->addDays(91)->toIso8601String()],
        ], [
            'until.after' => 'Choose a time in the future.',
            'until.before' => 'A special upload can be allowed for at most 90 days.',
        ]);
        $until = $data['until'] ? Carbon::parse($data['until'])->utc() : null;
        $had = PhotoUploadWindow::hasPass($student) ? $student->photo_upload_pass_until->toIso8601String() : null;

        PhotoUploadWindow::setPass($student, $until);
        ActivityLog::record($student, 'StudentUploadPass', null, $until ? ($had ? 'updated' : 'created') : 'deleted', [
            'old' => ['until' => $had],
            'new' => ['until' => $until?->toIso8601String()],
        ]);

        return new IdCardResource($student->refresh()->load(Student::ID_CARD_RELATIONS));
    }

    /** Lets a student who used up their portal sign-ins (PortalSignIns) sign in again, up to the limit. */
    public function resetSignIns(Student $student): IdCardResource
    {
        $used = PortalSignIns::used($student);
        PortalSignIns::reset($student);
        ActivityLog::record($student, 'StudentPortalSignIn', null, 'updated', [
            'old' => ['sign_ins' => $used],
            'new' => ['sign_ins' => 0],
        ]);

        return new IdCardResource($student->refresh()->load(Student::ID_CARD_RELATIONS));
    }

    public function deletePhoto(Student $student, StudentPhotos $photos): JsonResponse
    {
        $photos->remove($student);

        return response()->json(['message' => 'Photo removed.']);
    }
}
