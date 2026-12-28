<?php

namespace App\Http\Controllers\Setup;

use App\Http\Controllers\Controller;
use App\Models\CertificateSubjectResult;
use App\Models\Course;
use App\Models\FoundationCourse;
use App\Services\Courses\CourseImporter;
use App\Services\Courses\CourseSearch;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Academic Setup > Courses: /api/courses. A course title is changed here and nowhere else:
 * saving scores only ever creates missing courses (see CourseResolver).
 */
class CourseController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $f = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'auto_added' => ['nullable', 'boolean'],
            'sort' => ['nullable', Rule::in(['code', '-code'])],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);

        $search = trim($f['search'] ?? '');
        $page = Course::query()
            ->with('creator:id,name')
            ->when($search !== '', fn ($q) => $q->where(fn ($q) => $q
                ->where('code', 'like', '%'.Course::normalizeCode($search).'%')
                ->orWhereRaw('LOWER(title) like ?', ['%'.mb_strtolower(Course::normalizeTitle($search)).'%'])
                ->orWhere('title_kh', 'like', '%'.Course::normalizeTitle($search).'%')))
            ->when($request->boolean('auto_added'), fn ($q) => $q->where('source', Course::SOURCE_SCORE_INPUT))
            ->orderBy('code', ($f['sort'] ?? 'code') === '-code' ? 'desc' : 'asc')
            ->paginate($f['per_page'] ?? 25);

        return response()->json([
            'data' => $page->getCollection()->map(fn (Course $c) => $this->present($c))->values(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $data = $this->validated($request);
        $course = Course::create([...$data, 'source' => Course::SOURCE_MANUAL, 'created_by' => $request->user()->id, 'updated_by' => $request->user()->id]);

        return response()->json(['data' => $this->present($course->load('creator:id,name'))], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $course = Course::findOrFail($id);
        $course->update([...$this->validated($request, $course), 'updated_by' => $request->user()->id]);

        return response()->json(['data' => $this->present($course->load('creator:id,name'))]);
    }

    public function destroy(int $id): JsonResponse
    {
        $course = Course::findOrFail($id);

        // The foreign key (RESTRICT) is the backstop; this check gives the readable message.
        $used = CertificateSubjectResult::where('course_id', $course->id)->count();
        if ($used > 0) {
            return response()->json(['message' => "This course is used by {$used} saved score".($used === 1 ? '' : 's').' and cannot be deleted.'], 422);
        }

        $lists = FoundationCourse::where('course_id', $course->id)->count();
        if ($lists > 0) {
            return response()->json(['message' => "This course is on {$lists} foundation list".($lists === 1 ? '' : 's').' and cannot be deleted.'], 422);
        }

        $course->delete();

        return response()->json(['message' => 'Deleted.']);
    }

    /** Courses from Excel / CSV: Code, Title, Credits. Codes that already exist are skipped, never updated. */
    public function import(Request $request, CourseImporter $importer): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:10240', 'mimes:xlsx,csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
        ]);

        $file = $request->file('file');
        $report = $importer->import($file->getRealPath(), $file->getClientOriginalExtension(), $request->user()->id, $request->boolean('dry_run'));

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /** Autocomplete of the score page: same permissions as the score page, not Academic Setup. */
    public function search(Request $request, CourseSearch $search): JsonResponse
    {
        $request->validate(['q' => ['required', 'string', 'max:100']]);

        return response()->json(['data' => $search->suggest($request->string('q')->toString())]);
    }

    private function validated(Request $request, ?Course $course = null): array
    {
        // Normalize first so " eng 102 " is checked (and stored) as ENG102.
        $request->merge(['code' => Course::normalizeCode($request->input('code')), 'title' => Course::normalizeTitle($request->input('title'))]);

        // Only when sent, so a client that does not know the field never wipes it. Blank = no Khmer title.
        if ($request->has('title_kh')) {
            $request->merge(['title_kh' => Course::normalizeTitle($request->input('title_kh')) ?: null]);
        }

        return $request->validate([
            'code' => ['required', 'string', 'max:30', Rule::unique('courses', 'code')->ignore($course?->id)],
            'title' => ['required', 'string', 'max:255'],
            'title_kh' => ['sometimes', 'nullable', 'string', 'max:255'],
            'credits' => ['required', 'numeric', 'gt:0', 'max:30'],
        ]);
    }

    private function present(Course $c): array
    {
        return [
            'id' => $c->id, 'code' => $c->code, 'title' => $c->title, 'title_kh' => $c->title_kh, 'credits' => $c->credits, 'source' => $c->source,
            'created_by' => $c->creator?->name, 'created_at' => $c->created_at?->toIso8601String(),
        ];
    }
}
