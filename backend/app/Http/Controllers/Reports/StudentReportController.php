<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\StudentDashboard;
use App\Services\Reports\StudentReport;
use App\Services\Reports\StudentReportExporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** The registrar's Student Report: summary by campus and batch, one saved month against the one before. */
class StudentReportController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->report($request));
    }

    /** The same saved months as figures for the on-screen dashboard. */
    public function dashboard(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'month' => ['nullable', 'date_format:Y-m'],
            'period' => ['nullable', 'in:'.implode(',', StudentDashboard::PERIODS)],
            'campus_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
            'major_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
        ]);

        return response()->json((new StudentDashboard($filters, $request->user()->campusIds()))->toArray());
    }

    public function export(Request $request, StudentReportExporter $exporter): BinaryFileResponse
    {
        $report = $this->report($request);
        abort_if($report['month'] === null, 422, 'Save a month on the Monthly Report page first.');

        $path = tempnam(sys_get_temp_dir(), 'student-report').'.xlsx';
        $exporter->write($report, $path);

        return response()->download($path, "student-report-{$report['month']}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function report(Request $request): array
    {
        $filters = $request->validate(['month' => ['nullable', 'date_format:Y-m']]);

        return (new StudentReport($filters['month'] ?? null, $request->user()->campusIds()))->toArray();
    }
}
