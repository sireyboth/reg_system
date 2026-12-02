<?php

namespace App\Http\Controllers\Setup;

use App\Http\Controllers\Controller;
use App\Services\Setup\AcademicSetupSheets;
use App\Services\Setup\AcademicSetupTransfer;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use InvalidArgumentException;
use JsonException;
use Symfony\Component\HttpFoundation\Response;
use Throwable;

/**
 * Academic Setup export / import as Excel (every list, one sheet each), CSV (one list) or JSON
 * (every list, the `php artisan setup:export` format).
 */
class SetupTransferController extends Controller
{
    /**
     * GET /setup-export?format=xlsx|csv|json[&list=majors][&template=1]
     * CSV needs `list` (the list id from the screen, e.g. "majors", "class-groups", "student_status").
     */
    public function export(Request $request, AcademicSetupTransfer $transfer): Response
    {
        $data = $request->validate([
            'format' => ['sometimes', Rule::in(['json', 'xlsx', 'csv'])],
            'list' => ['nullable', 'string', 'max:40'],
            'template' => ['sometimes', 'boolean'],
        ]);
        $format = $data['format'] ?? 'json';
        $template = $request->boolean('template');
        $date = now()->format('Y-m-d');

        if ($format === 'json') {
            return response($transfer->exportJson(), 200, [
                'Content-Type' => 'application/json; charset=UTF-8',
                'Content-Disposition' => "attachment; filename=\"academic-setup-{$date}.json\"",
            ]);
        }

        $sheets = new AcademicSetupSheets($transfer);
        $path = tempnam(sys_get_temp_dir(), 'setup');

        if ($format === 'xlsx') {
            $sheets->writeXlsx($path, $template);
            $name = $template ? 'academic-setup-template.xlsx' : "academic-setup-{$date}.xlsx";
            $type = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
        } else {
            $key = AcademicSetupSheets::listKey($data['list'] ?? null);
            abort_if($key === null, 422, 'Choose which list to export as CSV.');
            $sheets->writeCsv($path, $key, $template);
            $slug = str_replace(['options.', '_'], ['', '-'], $key);
            $name = $template ? "{$slug}-template.csv" : "{$slug}-{$date}.csv";
            $type = 'text/csv; charset=UTF-8';
        }

        return response()->download($path, $name, ['Content-Type' => $type])->deleteFileAfterSend();
    }

    /**
     * POST /setup-import  file, dry_run, overwrite, list (for CSV / a single unnamed sheet).
     * Send dry_run=1 first for the preview, then the same file with dry_run=0 to save.
     */
    public function import(Request $request): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:10240', 'extensions:xlsx,csv,json'],
            'dry_run' => ['required', 'boolean'],
            'overwrite' => ['sometimes', 'boolean'],
            'list' => ['nullable', 'string', 'max:40'],
        ]);
        $overwrite = $request->boolean('overwrite');
        $dryRun = $request->boolean('dry_run');

        if ($overwrite && ! $request->user()->hasPermission('academic-setup.update')) {
            abort(403, 'Updating existing rows needs the Academic Setup "Edit" permission.');
        }

        $file = $request->file('file');
        $extension = strtolower($file->getClientOriginalExtension());
        $transfer = new AcademicSetupTransfer;
        $sheets = new AcademicSetupSheets($transfer);
        $report = ['dry_run' => $dryRun, 'overwrite' => $overwrite, 'fatal' => null, 'lists' => [], 'problems' => [], 'ignored_sheets' => []];

        try {
            $document = $extension === 'json'
                ? json_decode(file_get_contents($file->getRealPath()), true, flags: JSON_THROW_ON_ERROR)
                : $sheets->read($file->getRealPath(), $extension, AcademicSetupSheets::listKey($data['list'] ?? null));

            // A dry run does the real work, then rolls it back: the preview is exactly what saving would do.
            DB::beginTransaction();
            try {
                $stats = $transfer->import(is_array($document) ? $document : [], $overwrite);
                $dryRun ? DB::rollBack() : DB::commit();
            } catch (Throwable $e) {
                DB::rollBack();
                throw $e;
            }
        } catch (JsonException) {
            $report['fatal'] = 'This JSON file could not be read.';
        } catch (InvalidArgumentException $e) {
            $report['fatal'] = $e->getMessage();
        } catch (QueryException $e) {
            report($e);
            $report['fatal'] = 'A row could not be saved (a code or name may already be used by another row). Nothing was imported.';
        }

        $labels = AcademicSetupSheets::lists();
        if ($report['fatal'] === null) {
            foreach ($stats as $key => $s) {
                $report['lists'][] = ['list' => $labels[$key] ?? ($key === 'options' ? 'Options (Status, Absent…)' : $key), ...$s];
            }
        }

        foreach ($sheets->problems as [$sheet, $row, $message]) {
            $report['problems'][] = ['list' => $sheet, 'row' => $row, 'name' => null, 'message' => $message];
        }
        foreach ($transfer->problems as [$list, $name, $message]) {
            $report['problems'][] = ['list' => $labels[$list] ?? $list, 'row' => null, 'name' => $name, 'message' => $message];
        }
        $report['ignored_sheets'] = $sheets->ignoredSheets;

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }
}
