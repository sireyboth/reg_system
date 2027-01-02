<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\ManagementSummary;
use App\Services\Reports\ManagementSummaryExporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** The one-page Monthly Summary Report for management. */
class ManagementSummaryController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->report($request));
    }

    public function export(Request $request, ManagementSummaryExporter $exporter): BinaryFileResponse
    {
        $report = $this->report($request);
        abort_if($report['month'] === null, 422, 'Save a month on the Monthly Report page first.');

        $path = tempnam(sys_get_temp_dir(), 'summary-report').'.xlsx';
        $exporter->write($report, $path);

        return response()->download($path, "summary-report-{$report['month']}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function report(Request $request): array
    {
        $filters = $request->validate(['month' => ['nullable', 'date_format:Y-m'], 'campus_id' => ['nullable', 'integer']]);
        $campus = isset($filters['campus_id']) ? (int) $filters['campus_id'] : null;

        // Users limited to some campuses may only ask about those.
        $campuses = $request->user()->campusIds();
        abort_if($campus !== null && $campuses !== null && ! in_array($campus, $campuses, true), 403, 'This campus is not one of yours.');

        return (new ManagementSummary($filters['month'] ?? null, $campus, $campuses))->toArray();
    }
}
