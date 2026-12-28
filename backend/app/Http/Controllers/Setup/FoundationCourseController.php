<?php

namespace App\Http\Controllers\Setup;

use App\Http\Controllers\Controller;
use App\Models\FoundationCourse;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/** Academic Setup > Foundation courses: /api/foundation-courses. One list per batch and major, always read and saved whole. */
class FoundationCourseController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate($this->listRules());

        return $this->list((int) $data['batch_id'], (int) $data['major_id']);
    }

    /** Replaces the list of that batch and major; the order of `items` is the printed order. */
    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            ...$this->listRules(),
            'items' => ['present', 'array', 'max:60'],
            'items.*.course_id' => ['required', 'integer', 'distinct', 'exists:courses,id'],
            'items.*.semester_no' => ['required', 'integer', 'in:1,2'],
            'items.*.is_oriented' => ['sometimes', 'boolean'],
        ]);
        [$batchId, $majorId] = [(int) $data['batch_id'], (int) $data['major_id']];

        DB::transaction(function () use ($data, $batchId, $majorId) {
            FoundationCourse::where('batch_id', $batchId)->where('major_id', $majorId)->delete();
            $now = now();
            FoundationCourse::insert(array_map(fn (array $item, int $order) => [
                'batch_id' => $batchId, 'major_id' => $majorId, 'course_id' => $item['course_id'], 'semester_no' => $item['semester_no'],
                'is_oriented' => (bool) ($item['is_oriented'] ?? false),
                'sort_order' => $order, 'created_at' => $now, 'updated_at' => $now,
            ], array_values($data['items']), array_keys(array_values($data['items']))));
        });

        return $this->list($batchId, $majorId);
    }

    private function listRules(): array
    {
        return [
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'major_id' => ['required', 'integer', 'exists:majors,id'],
        ];
    }

    private function list(int $batchId, int $majorId): JsonResponse
    {
        $rows = FoundationCourse::with('course')->where('batch_id', $batchId)->where('major_id', $majorId)->orderBy('semester_no')->orderBy('sort_order')->get();

        return response()->json(['data' => $rows->map(fn (FoundationCourse $f) => [
            'course_id' => $f->course_id, 'semester_no' => $f->semester_no, 'is_oriented' => $f->is_oriented, 'code' => $f->course->code,
            'title' => $f->course->title, 'title_kh' => $f->course->title_kh, 'credits' => $f->course->credits,
        ])->values()]);
    }
}
