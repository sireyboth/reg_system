<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Student;
use App\Services\Students\StudentExporter;
use App\Services\Students\StudentImporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class StudentImportExportController extends Controller
{
    /** Students matching the list filters, as .xlsx in the registration sheet layout. */
    public function export(Request $request, StudentExporter $exporter): BinaryFileResponse
    {
        $filters = $request->validate(StudentController::filterRules());

        $query = Student::query()
            ->when($request->boolean('trashed'), fn ($q) => $q->onlyTrashed())
            ->filter($filters);

        // Who took a copy of the student list out of the system, and which part of it.
        ActivityLog::record($request->user(), 'StudentExport', null, 'exported', ['new' => [
            'rows' => (clone $query)->count(),
            'filters' => array_filter($filters, fn ($v) => $v !== null && $v !== '' && $v !== []),
            'trashed' => $request->boolean('trashed'),
        ]]);

        $path = $this->tempPath();
        $exporter->write($query, $path);

        return $this->download($path, 'students-'.now()->format('Y-m-d-His').'.xlsx');
    }

    /** Empty sheet with the column headers, for filling in by hand. */
    public function template(StudentExporter $exporter): BinaryFileResponse
    {
        $path = $this->tempPath();
        $exporter->write(null, $path);

        return $this->download($path, 'student-import-template.xlsx');
    }

    /**
     * Imports the sheet. Send dry_run=1 first to get the preview report, then the same file with
     * dry_run=0 to save. mode=create rejects registrations that already exist (same ID + Status +
     * Major); mode=update updates them instead.
     */
    public function import(Request $request): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:20480', 'extensions:xlsx,csv'],
            'mode' => ['required', Rule::in(['create', 'update'])],
            'dry_run' => ['required', 'boolean'],
            'create_missing' => ['sometimes', 'boolean'],
        ]);

        if ($data['mode'] === 'update' && ! $request->user()->hasPermission('students.update')) {
            abort(403, 'Updating existing students needs the Students "Edit" permission.');
        }

        $file = $request->file('file');
        $importer = new StudentImporter($data['mode'], $request->boolean('create_missing', true), $request->user()->id);

        // Large sheets take a while; the request must not be cut off half way.
        @set_time_limit(600);

        $report = $importer->import($file->getRealPath(), $request->boolean('dry_run'), $file->getClientOriginalExtension());

        // One summary line per saved import. Each created/updated student also gets its own line.
        if (! $report->dryRun && ! $report->fatal) {
            $summary = $report->toArray();
            ActivityLog::record($request->user(), 'StudentImport', null, 'imported', ['new' => [
                'file' => $file->getClientOriginalName(),
                'mode' => $data['mode'],
                ...array_intersect_key($summary, array_flip(['total_rows', 'created', 'updated', 'failed'])),
            ]]);
        }

        return response()->json($report->toArray(), $report->fatal ? 422 : 200);
    }

    private function tempPath(): string
    {
        return tempnam(sys_get_temp_dir(), 'students').'.xlsx';
    }

    private function download(string $path, string $name): BinaryFileResponse
    {
        return response()->download($path, $name, [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }
}
