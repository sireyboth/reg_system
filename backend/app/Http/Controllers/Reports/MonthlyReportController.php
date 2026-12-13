<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\ChartColor;
use App\Models\ChartCountBand;
use App\Models\StudentSnapshot;
use App\Services\Reports\EnrollmentTrends;
use App\Services\Reports\MajorDetailReport;
use App\Services\Reports\MonthlyReport;
use App\Services\Reports\MonthlyReportExporter;
use App\Services\Reports\MonthlySnapshotTaker;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

class MonthlyReportController extends Controller
{
    private const MONTH = ['nullable', 'date_format:Y-m'];

    /** The report: every saved month in the range, per campus, and two months compared. */
    public function show(Request $request): JsonResponse
    {
        return response()->json($this->report($request)->toArray());
    }

    public function export(Request $request, MonthlyReportExporter $exporter): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'monthly').'.xlsx';
        $exporter->write($this->report($request)->toArray(), $path);

        return response()->download($path, 'monthly-report-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /**
     * Saves the student list as it is now as the given month (replacing that month if it was saved
     * before). Do this after importing the main list of every campus.
     */
    public function store(Request $request, MonthlySnapshotTaker $taker): JsonResponse
    {
        $data = $request->validate([
            'month' => ['required', 'date_format:Y-m'],
            'note' => ['nullable', 'string', 'max:255'],
        ]);

        @set_time_limit(300);
        $snapshot = $taker->take($data['month'], $request->user()->id, $data['note'] ?? null);

        return response()->json([
            'month' => $snapshot->month,
            'label' => MonthlyReport::label($snapshot->month),
            'row_count' => $snapshot->row_count,
        ], 201);
    }

    public function destroy(string $month): JsonResponse
    {
        StudentSnapshot::query()->where('month', $month)->firstOrFail()->delete();

        return response()->json(null, 204);
    }

    /** One saved month by major, degree type and shift, for one campus and batch (or all). */
    public function detail(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'month' => self::MONTH,
            'campus_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
            'year_level' => ['nullable', 'integer', 'min:1', 'max:'.config('students.max_year_level')],
            'semester' => ['nullable', 'integer', 'min:1', 'max:'.config('students.semesters_per_year')],
        ]);

        return response()->json((new MajorDetailReport($filters, $request->user()->campusIds()))->toArray());
    }

    /** Saved months per study year, and new registrations per day and month, for the trends page. */
    public function trends(Request $request): JsonResponse
    {
        $filters = $request->validate([
            ...array_fill_keys(EnrollmentTrends::STUDENT_FILTERS, ['nullable', 'integer']),
            'day_month' => self::MONTH,
        ]);

        return response()->json((new EnrollmentTrends($filters, $request->user()->campusIds()))->toArray());
    }

    /** Replaces every chart colour with the list sent. */
    public function saveColors(Request $request): JsonResponse
    {
        $data = $request->validate([
            'colors' => ['present', 'array', 'max:2000'],
            'colors.*.subject_type' => ['required', Rule::in(ChartColor::SUBJECT_TYPES)],
            'colors.*.subject_id' => ['required', 'integer'],
            'colors.*.shift_id' => ['nullable', 'integer'],
            'colors.*.color' => ['required', 'regex:/^#[0-9a-fA-F]{6}$/'],
            // Optional, so older clients that only send colours leave the bands alone.
            'count_bands' => ['sometimes', 'array', 'max:20'],
            'count_bands.*.min_students' => ['required', 'integer', 'min:0', 'max:100000', 'distinct'],
            'count_bands.*.color' => ['required', 'regex:/^#[0-9a-fA-F]{6}$/'],
            'count_bands.*.label' => ['nullable', 'string', 'max:60'],
        ]);

        // One colour per faculty / major / shift / major-in-a-shift: the last one sent wins.
        $colors = collect($data['colors'])
            ->map(fn ($c) => [
                'subject_type' => $c['subject_type'],
                'subject_id' => $c['subject_id'],
                'shift_id' => $c['subject_type'] === 'major' ? ($c['shift_id'] ?? null) : null,
                'color' => strtolower($c['color']),
                'created_at' => now(),
                'updated_at' => now(),
            ])
            ->keyBy(fn ($c) => "{$c['subject_type']}|{$c['subject_id']}|{$c['shift_id']}")
            ->values()->all();

        $bands = array_key_exists('count_bands', $data)
            ? collect($data['count_bands'])->map(fn ($b) => [
                'min_students' => $b['min_students'],
                'color' => strtolower($b['color']),
                'label' => filled($b['label'] ?? null) ? trim($b['label']) : null,
                'created_at' => now(),
                'updated_at' => now(),
            ])->all()
            : null;

        DB::transaction(function () use ($colors, $bands) {
            ChartColor::query()->delete();
            foreach (array_chunk($colors, 500) as $chunk) {
                ChartColor::query()->insert($chunk);
            }
            if ($bands !== null) {
                ChartCountBand::query()->delete();
                ChartCountBand::query()->insert($bands);
            }
        });

        return response()->json([
            'colors' => ChartColor::query()->get(['subject_type', 'subject_id', 'shift_id', 'color']),
            'count_bands' => ChartCountBand::listed(),
        ]);
    }

    private function report(Request $request): MonthlyReport
    {
        $filters = $request->validate([
            ...array_fill_keys(MonthlyReport::FILTERS, ['nullable', 'integer']),
            'from' => self::MONTH,
            'to' => self::MONTH,
            'base' => self::MONTH,
            'target' => self::MONTH,
        ]);

        return new MonthlyReport($filters, $request->user()->campusIds());
    }
}
