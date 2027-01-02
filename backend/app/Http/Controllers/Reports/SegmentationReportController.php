<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\SegmentationReport;
use App\Services\Reports\SegmentationReportExporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Where the students of a batch come from: province of birth and high school. */
class SegmentationReportController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->report($request));
    }

    public function export(Request $request, SegmentationReportExporter $exporter): BinaryFileResponse
    {
        $report = $this->report($request);
        abort_if($report['sheets'] === [], 422, 'There are no students to export.');

        $path = tempnam(sys_get_temp_dir(), 'segmentation').'.xlsx';
        $exporter->write($report, $path);

        return response()->download($path, 'segmentation-'.Str::slug($report['batch_label']).'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function report(Request $request): array
    {
        // batches: "all" or ids such as "3,4"; left out = the newest batch.
        $filters = $request->validate(['batches' => ['nullable', 'string', 'regex:/^(all|\d+(,\d+)*)$/'], 'campus_id' => ['nullable', 'integer'], 'total_only' => ['nullable', 'boolean']]);
        $batches = $filters['batches'] ?? null;
        if ($batches !== null && $batches !== 'all') {
            $batches = array_map('intval', explode(',', $batches));
        }
        $campus = isset($filters['campus_id']) ? (int) $filters['campus_id'] : null;

        // Users limited to some campuses may only ask about those.
        $campuses = $request->user()->campusIds();
        abort_if($campus !== null && $campuses !== null && ! in_array($campus, $campuses, true), 403, 'This campus is not one of yours.');

        return (new SegmentationReport($batches, $campus, $campuses, (bool) ($filters['total_only'] ?? false)))->toArray();
    }
}
