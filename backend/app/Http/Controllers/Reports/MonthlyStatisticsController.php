<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\MonthlyStatistics;
use App\Services\Reports\MonthlyStatisticsExporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** The registrar's one-page monthly students statistics. */
class MonthlyStatisticsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $filters = $this->filters($request);
        $campusIds = $request->user()->campusIds();

        return response()->json(MonthlyStatistics::withFemale(
            (new MonthlyStatistics($filters, $campusIds))->toArray(),
            (new MonthlyStatistics($filters, $campusIds, femaleOnly: true))->toArray(),
        ));
    }

    /** The same figures as an Excel workbook for management. */
    public function export(Request $request, MonthlyStatisticsExporter $exporter): BinaryFileResponse
    {
        $report = (new MonthlyStatistics($this->filters($request), $request->user()->campusIds()))->toArray();
        $path = tempnam(sys_get_temp_dir(), 'statistics').'.xlsx';
        $exporter->write($report, $path);

        $campus = $report['campus']['code'] ?? 'all-campuses';

        return response()->download($path, "monthly-statistics-{$campus}-{$report['month']}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function filters(Request $request): array
    {
        return $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
        ]);
    }
}
