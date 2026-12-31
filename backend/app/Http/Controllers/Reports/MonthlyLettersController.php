<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\MonthlyLetters;
use App\Services\Reports\MonthlyLettersExporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** The monthly Certificate Letters report, from the Outgoing Letters register. */
class MonthlyLettersController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->report($request));
    }

    public function export(Request $request, MonthlyLettersExporter $exporter): BinaryFileResponse
    {
        $report = $this->report($request);
        $path = tempnam(sys_get_temp_dir(), 'letters-report').'.xlsx';
        $exporter->write($report, $path);

        return response()->download($path, "certificate-letters-{$report['month']}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function report(Request $request): array
    {
        $filters = $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
        ]);

        return (new MonthlyLetters($filters, $request->user()->campusIds()))->toArray();
    }
}
