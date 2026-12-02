<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Controller;
use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\Lecturer;
use App\Services\Exams\ExamSetupExporter;
use App\Services\Exams\LecturerImporter;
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
        $search = $request->validate(['search' => ['nullable', 'string', 'max:100']])['search'] ?? null;

        $items = $model::query()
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
        $item = $model::create($request->validate($this->rules($type)));

        return response()->json(['data' => $item->fresh()], 201);
    }

    public function update(Request $request, string $type, int $id): JsonResponse
    {
        $item = $this->model($type)::findOrFail($id);
        $data = $request->validate($this->rules($type, $item));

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

        return response()->json(['data' => $item->fresh()]);
    }

    public function destroy(string $type, int $id): JsonResponse
    {
        $item = $this->model($type)::findOrFail($id);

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

    private function rules(string $type, ?Model $item = null): array
    {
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
                'code' => ['required', 'string', 'max:30', Rule::unique('exam_rooms', 'code')->ignore($item?->id)],
                'building' => ['nullable', 'string', 'max:255'],
                'capacity' => ['required', 'integer', 'between:1,500'],
            ],
        };
    }
}
