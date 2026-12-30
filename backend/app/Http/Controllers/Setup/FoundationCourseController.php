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
    /** The batches and majors that already have courses, newest batch first. */
    public function lists(): JsonResponse
    {
        $rows = FoundationCourse::with(['batch', 'major.faculty', 'course'])->get();
        // Two faculties may share a major name: only then is the faculty added to it.
        $shared = $rows->unique('major_id')->countBy(fn (FoundationCourse $f) => $f->major->name_en)->filter(fn (int $n) => $n > 1);

        $lists = $rows->groupBy(fn (FoundationCourse $f) => "{$f->batch_id}-{$f->major_id}")->map(function ($items) use ($shared) {
            ['batch' => $batch, 'major' => $major] = $items->first();

            return [
                'batch_id' => $batch->id,
                'batch' => $batch->name_en ?: $batch->code,
                'major_id' => $major->id,
                'major' => $shared->has($major->name_en) ? "{$major->name_en} ({$major->faculty?->name_en})" : $major->name_en,
                'major_kh' => $major->name_kh,
                'semester_1' => $items->where('semester_no', 1)->count(),
                'semester_2' => $items->where('semester_no', 2)->count(),
                'credits' => $items->sum(fn (FoundationCourse $f) => $f->course->credits),
            ];
        });

        return response()->json(['data' => $lists->sortBy([
            fn (array $a, array $b) => strnatcasecmp($b['batch'], $a['batch']),
            fn (array $a, array $b) => strnatcasecmp($a['major'], $b['major']),
        ])->values()]);
    }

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
