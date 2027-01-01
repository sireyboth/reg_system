<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\EnrollmentByYear;
use App\Services\Reports\FacultyMajorSheet;
use App\Services\Reports\FacultyMonths;
use App\Services\Reports\FacultyReportExporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** "Students by Year": studying now by group and year level, and each batch semester by semester. */
class EnrollmentByYearController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->report($request));
    }

    /** The Faculty Report's "By month" table. */
    public function months(Request $request, FacultyMonths $months): JsonResponse
    {
        $filters = $this->filters($request) + $request->validate(['degree_type_id' => ['nullable', 'integer']]);

        return response()->json($months->toArray($filters, $request->user()->campusIds()));
    }

    /** The printed "Students by Faculty and Major" pages. */
    public function sheet(Request $request): JsonResponse
    {
        return response()->json((new FacultyMajorSheet($this->filters($request)))->toArray());
    }

    /** The printed pages for a saved month, beside the month it is compared with. */
    public function compare(Request $request, FacultyMonths $months): JsonResponse
    {
        $picked = $request->validate(['month' => ['nullable', 'date_format:Y-m'], 'base' => ['nullable', 'date_format:Y-m']]);

        return response()->json($months->compare($this->filters($request), $request->user()->campusIds(), $picked['month'] ?? null, $picked['base'] ?? null));
    }

    /** The "Faculty Report" workbook: the same figures, to take away and analyse. */
    public function export(Request $request, FacultyReportExporter $exporter): BinaryFileResponse
    {
        $report = $this->report($request);

        $path = tempnam(sys_get_temp_dir(), 'faculty-report').'.xlsx';
        $majorSheet = (new FacultyMajorSheet($this->filters($request)))->toArray();
        $months = app(FacultyMonths::class)->toArray($this->filters($request), $request->user()->campusIds());
        $exporter->write($report, $majorSheet, $months, $this->filterNames($report), $path);

        return response()->download($path, 'faculty-report-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function report(Request $request): array
    {
        return (new EnrollmentByYear($this->filters($request)))->toArray();
    }

    private function filters(Request $request): array
    {
        return $request->validate([
            'faculty_id' => ['nullable', 'integer'],
            'campus_id' => ['nullable', 'integer'],
            'major_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
        ]);
    }

    /** What the workbook covers, in words. */
    private function filterNames(array $report): string
    {
        $parts = [];
        foreach ($this->filters(request()) as $key => $id) {
            $group = str_replace('_id', '', $key);
            $match = collect($report['options'][$group] ?? [])->firstWhere('id', (int) $id);
            if ($id && $match) {
                $parts[] = $match['label'];
            }
        }

        return $parts ? implode(' · ', $parts) : 'All faculties and campuses';
    }
}
