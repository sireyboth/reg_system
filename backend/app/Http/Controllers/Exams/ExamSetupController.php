<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Controller;
use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\Lecturer;
use App\Services\Exams\ExamSetupExporter;
use App\Services\Exams\LecturerImporter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Exam Setup lists: /api/exam-setup/{type} for lecturers, subjects and rooms.
 */
class ExamSetupController extends Controller
{
    private const TYPES = [
        'lecturers' => Lecturer::class,
        'subjects' => ExamSubject::class,
        'rooms' => ExamRoom::class,
    ];

    public function index(Request $request, string $type): JsonResponse
    {
        $model = $this->model($type);
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'campus_id' => ['nullable', 'integer'],
        ]);
        $search = $filters['search'] ?? null;

        $items = $model::query()
            ->when($type === 'rooms', fn ($q) => $this->limitRoomsToUser($q, $request)
                ->when($filters['campus_id'] ?? null, fn ($q, $c) => $q->where('campus_id', $c))
                ->with('campus:id,name_en,name_kh'))
            ->when($search, fn ($q, $s) => $q->where(fn ($q) => $type === 'rooms'
                ? $q->where('code', 'like', "%{$s}%")->orWhere('building', 'like', "%{$s}%")
                : $q->where('name_en', 'like', "%{$s}%")->orWhere('name_kh', 'like', "%{$s}%")->orWhere('code', 'like', "%{$s}%")))
            ->ordered()
            ->get();

        return response()->json(['data' => $items]);
    }

    public function store(Request $request, string $type): JsonResponse
    {
        $model = $this->model($type);
        $this->defaultCampus($type, $request);
        $item = $model::create($request->validate($this->rules($type, $request), $this->messages($type)));

        return response()->json(['data' => $this->fresh($item)], 201);
    }

    public function update(Request $request, string $type, int $id): JsonResponse
    {
        $item = $this->find($type, $id, $request);
        $this->defaultCampus($type, $request, $item);
        $data = $request->validate($this->rules($type, $request, $item), $this->messages($type));

        // A room's seat limit can never drop below the highest seat already given out in it.
        if ($item instanceof ExamRoom && isset($data['capacity'])) {
            $highest = (int) ExamAssignment::where('exam_room_id', $item->id)->max('seat_no');
            if ($data['capacity'] < $highest) {
                return response()->json([
                    'message' => "Seat {$highest} in room {$item->code} is already given to a student.",
                    'errors' => ['capacity' => ["Must be at least {$highest}: seat {$highest} is already in use."]],
                ], 422);
            }
        }

        $item->update($data);

        return response()->json(['data' => $this->fresh($item)]);
    }

    public function destroy(Request $request, string $type, int $id): JsonResponse
    {
        $item = $this->find($type, $id, $request);

        try {
            $item->delete();
        } catch (QueryException) {
            abort(422, 'This item is used by an exam and cannot be deleted. Mark it inactive instead.');
        }

        return response()->json(['message' => 'Deleted.']);
    }

    /** Lecturer list from Excel / CSV: ID, English name, Khmer name, Phone. Existing IDs are updated. */
    public function importLecturers(Request $request, LecturerImporter $importer): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:10240', 'mimes:xlsx,csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
        ]);

        $file = $request->file('file');
        $report = $importer->import($file->getRealPath(), $file->getClientOriginalExtension(), $request->boolean('dry_run'));

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /** Excel: every list, one sheet each. CSV: the one list named by `list`. */
    public function export(Request $request, ExamSetupExporter $exporter): BinaryFileResponse
    {
        $data = $request->validate([
            'format' => ['sometimes', Rule::in(['xlsx', 'csv'])],
            'list' => ['required_if:format,csv', 'nullable', Rule::in(array_keys(ExamSetupExporter::LISTS))],
        ]);
        $date = now()->format('Y-m-d');
        $path = tempnam(sys_get_temp_dir(), 'exam-setup');

        if (($data['format'] ?? 'xlsx') === 'csv') {
            $exporter->writeCsv($path, $data['list']);

            return response()->download($path, "exam-{$data['list']}-{$date}.csv", ['Content-Type' => 'text/csv; charset=UTF-8'])
                ->deleteFileAfterSend();
        }

        $exporter->writeXlsx($path);

        return response()->download($path, "exam-setup-{$date}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** @return class-string<Model> */
    private function model(string $type): string
    {
        abort_unless(isset(self::TYPES[$type]), 404, 'Unknown exam setup list.');

        return self::TYPES[$type];
    }

    /** The item, or 404. A campus user cannot reach another campus's rooms. */
    private function find(string $type, int $id, Request $request): Model
    {
        $query = $this->model($type)::query();
        if ($type === 'rooms') {
            $this->limitRoomsToUser($query, $request);
        }

        return $query->findOrFail($id);
    }

    /** Rooms of the user's campuses only (rooms without a campus are left to users who see every campus). */
    private function limitRoomsToUser(Builder $query, Request $request): Builder
    {
        $ids = $request->user()->campusIds();

        return $ids === null ? $query : $query->whereIn('campus_id', $ids);
    }

    private function fresh(Model $item): Model
    {
        $item = $item->fresh();

        return $item instanceof ExamRoom ? $item->load('campus:id,name_en,name_kh') : $item;
    }

    /**
     * A room saved without a campus (older pages, quick seat-limit edits) keeps the campus it has, or,
     * when new, gets the user's campus if they have exactly one. Only then is a campus still required.
     */
    private function defaultCampus(string $type, Request $request, ?Model $item = null): void
    {
        if ($type !== 'rooms' || $request->filled('campus_id')) {
            return;
        }
        $ids = $request->user()->campusIds();
        $campusId = $item?->campus_id ?? ($ids !== null && count($ids) === 1 ? $ids[0] : null);
        if ($campusId) {
            $request->merge(['campus_id' => $campusId]);
        }
    }

    private function messages(string $type): array
    {
        return $type !== 'rooms' ? [] : [
            'campus_id.required' => 'Choose the campus this room belongs to.',
            'campus_id.in' => 'Choose one of your own campuses.',
            'code.unique' => 'This campus already has a room with this number.',
        ];
    }

    private function rules(string $type, Request $request, ?Model $item = null): array
    {
        $campusIds = $request->user()->campusIds();

        $common = [
            'is_active' => ['sometimes', 'boolean'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:65000'],
        ];

        return $common + match ($type) {
            'lecturers' => [
                // Optional: lecturers added by an exam import have no ID until someone fills it in.
                'code' => ['nullable', 'string', 'max:30', Rule::unique('lecturers', 'code')->ignore($item?->id)],
                'name_en' => ['required', 'string', 'max:255'],
                'name_kh' => ['nullable', 'string', 'max:255'],
                'phone' => ['nullable', 'string', 'max:30'],
            ],
            'subjects' => [
                'code' => ['nullable', 'string', 'max:30', Rule::unique('exam_subjects', 'code')->ignore($item?->id)],
                'name_en' => ['required', 'string', 'max:255', Rule::unique('exam_subjects', 'name_en')->ignore($item?->id)],
                'name_kh' => ['nullable', 'string', 'max:255'],
            ],
            'rooms' => [
                // A campus user can only add or move a room within their own campuses.
                'campus_id' => ['required', 'integer', 'exists:campuses,id', ...($campusIds === null ? [] : [Rule::in($campusIds)])],
                // Room numbers repeat across campuses; inside one campus they are unique.
                'code' => ['required', 'string', 'max:30', Rule::unique('exam_rooms', 'code')
                    ->where('campus_id', $request->integer('campus_id'))->ignore($item?->id)],
                'building' => ['nullable', 'string', 'max:255'],
                'capacity' => ['required', 'integer', 'between:1,500'],
            ],
        };
    }
}
