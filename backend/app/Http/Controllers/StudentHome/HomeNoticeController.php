<?php

namespace App\Http\Controllers\StudentHome;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\HomeNotice;
use App\Services\StudentHome\HomeNoticeExporter;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Student Home Page screen: the notices the office writes for /home. */
class HomeNoticeController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $page = $this->filtered($request)->paginate(20);

        return response()->json([
            'data' => $page->getCollection()->map(fn (HomeNotice $n) => $this->row($n))->all(),
            'meta' => ['last_page' => $page->lastPage(), 'total' => $page->total()],
        ]);
    }

    public function export(Request $request, HomeNoticeExporter $exporter): BinaryFileResponse
    {
        $query = $this->filtered($request);
        ActivityLog::record($request->user(), 'HomeNoticeExport', null, 'exported', ['new' => ['rows' => (clone $query)->count()]]);
        $path = tempnam(sys_get_temp_dir(), 'home-notices').'.xlsx';
        $exporter->write($query, $path);

        return response()->download($path, 'office-notices-'.now()->format('Y-m-d-His').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    public function store(Request $request): JsonResponse
    {
        $notice = HomeNotice::create([...$this->validated($request), 'created_by' => $request->user()->id, 'updated_by' => $request->user()->id]);

        return response()->json(['data' => $this->row($notice)], 201);
    }

    public function update(Request $request, HomeNotice $notice): JsonResponse
    {
        $notice->update([...$this->validated($request), 'updated_by' => $request->user()->id]);

        return response()->json(['data' => $this->row($notice)]);
    }

    public function destroy(HomeNotice $notice): JsonResponse
    {
        $notice->delete();

        return response()->json(['message' => 'Notice deleted.']);
    }

    private function filtered(Request $request): Builder
    {
        $filters = $request->validate([
            'state' => ['nullable', Rule::in(HomeNotice::STATES)],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        return HomeNotice::query()->with('creator:id,name')->inState($filters['state'] ?? '')->orderByDesc('starts_on')->orderByDesc('id');
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'title_km' => ['required', 'string', 'max:120'],
            'title_en' => ['nullable', 'string', 'max:120'],
            'body_km' => ['required', 'string', 'max:500'],
            'body_en' => ['nullable', 'string', 'max:500'],
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after_or_equal:starts_on'],
        ], ['ends_on.after_or_equal' => 'The last day cannot be before the first day.']);
    }

    private function row(HomeNotice $notice): array
    {
        return [
            ...$notice->only(['id', 'title_km', 'title_en', 'body_km', 'body_en']),
            'starts_on' => $notice->starts_on->format('Y-m-d'),
            'ends_on' => $notice->ends_on->format('Y-m-d'),
            'state' => $notice->state(),
            'created_by' => $notice->creator?->name,
        ];
    }
}
