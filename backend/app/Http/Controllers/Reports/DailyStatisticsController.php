<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\AppSetting;
use App\Services\Reports\DailyStatistics;
use App\Services\Reports\DailyStatisticsSender;
use App\Services\Reports\DailyTodayExporter;
use App\Services\Reports\YearOneBoard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Daily Statistics: the Year 1 payment board, the day-by-day record and its Telegram send. */
class DailyStatisticsController extends Controller
{
    public function board(Request $request): JsonResponse
    {
        $filters = $request->validate(['batch_id' => ['nullable', 'integer'], 'date' => ['nullable', 'date_format:Y-m-d']]);
        $board = new YearOneBoard(isset($filters['batch_id']) ? (int) $filters['batch_id'] : null, $request->user()->campusIds());
        $board->record();

        return response()->json($board->toArray($filters['date'] ?? null));
    }

    /** Ends a batch's Year 1 enrolment season: the board keeps its figures as they are now. */
    public function closeSeason(Request $request): Response
    {
        (new YearOneBoard($this->seasonBatch($request)))->close($request->user());

        return response()->noContent();
    }

    /** Undoes closing: the board counts from the student list again. */
    public function reopenSeason(Request $request): Response
    {
        YearOneBoard::reopen($this->seasonBatch($request), $request->user());

        return response()->noContent();
    }

    private function seasonBatch(Request $request): int
    {
        // The season is the whole school's, so a user of some campuses cannot end it.
        abort_if($request->user()->campusIds() !== null, 403, 'Only a user of all campuses can close or reopen a season.');

        return (int) $request->validate(['batch_id' => ['required', 'integer', 'exists:batches,id']])['batch_id'];
    }

    /** The figures the office types: plan per campus, enrolment dates and earlier batches. */
    public function saveBoard(Request $request): Response
    {
        $number = ['nullable', 'integer', 'min:0', 'max:1000000'];
        $data = $request->validate([
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'targets' => ['present', 'array'], 'targets.*' => $number,
            'previous' => ['present', 'array'], 'previous.*' => ['array'], 'previous.*.*' => $number,
            'intakes' => ['sometimes', 'array', 'max:8'], 'intakes.*' => ['array'], 'intakes.*.*' => $number,
            'names' => ['sometimes', 'array'], 'names.*' => ['nullable', 'string', 'max:80'],
            'dates' => ['present', 'array', 'max:8'],
            'dates.*.label' => ['required', 'string', 'max:80'],
            'dates.*.first' => ['nullable', 'date_format:Y-m-d'],
            'dates.*.second' => ['nullable', 'date_format:Y-m-d'],
        ]);
        abort_if(YearOneBoard::closed((int) $data['batch_id']) !== null, 422, 'This Year 1 season is closed. Reopen it to change the board.');
        $campuses = $request->user()->campusIds();
        $saved = YearOneBoard::settings((int) $data['batch_id']);

        // A user of some campuses changes only their own columns; an emptied box goes back to "not set".
        $merge = function (array $old, array $new) use ($campuses): array {
            foreach ($new as $campus => $value) {
                abort_if($campuses !== null && ! in_array((int) $campus, $campuses, true), 403, 'This campus is not one of yours.');
                if ($value === null) {
                    unset($old[$campus]);
                } else {
                    $old[$campus] = (int) $value;
                }
            }

            return $old;
        };

        $previous = $saved['previous'] ?? [];
        foreach ($data['previous'] as $batchId => $values) {
            $previous[$batchId] = $merge($previous[$batchId] ?? [], $values);
        }

        $intakes = $saved['intakes'] ?? [];
        foreach ($data['intakes'] ?? [] as $label => $values) {
            $intakes[$label] = $merge($intakes[$label] ?? [], $values);
        }

        $names = YearOneBoard::names();
        foreach ($data['names'] ?? [] as $campus => $name) {
            abort_if($campuses !== null && ! in_array((int) $campus, $campuses, true), 403, 'This campus is not one of yours.');
            // An emptied box goes back to the usual name.
            if (trim((string) $name) === '') {
                unset($names[$campus]);
            } else {
                $names[$campus] = trim($name);
            }
        }
        AppSetting::put(YearOneBoard::NAMES_KEY, json_encode($names), $request->user()->id);

        AppSetting::put(YearOneBoard::settingKey((int) $data['batch_id']), json_encode([
            'targets' => $merge($saved['targets'] ?? [], $data['targets']),
            'previous' => array_filter($previous),
            'intakes' => array_filter($intakes),
            // The dates are for the whole school, so a campus user cannot change them.
            'dates' => $campuses === null ? array_values($data['dates']) : ($saved['dates'] ?? []),
        ]), $request->user()->id);

        return response()->noContent();
    }

    public function daily(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'month' => ['nullable', 'date_format:Y-m'], 'batch_id' => ['nullable', 'integer'], 'campus_id' => ['nullable', 'integer'],
        ]);
        $campus = isset($filters['campus_id']) ? (int) $filters['campus_id'] : null;
        $campuses = $request->user()->campusIds();
        abort_if($campus !== null && $campuses !== null && ! in_array($campus, $campuses, true), 403, 'This campus is not one of yours.');

        return response()->json((new DailyStatistics($filters['month'] ?? null, isset($filters['batch_id']) ? (int) $filters['batch_id'] : null, $campus, $campuses))->toArray());
    }

    public function day(Request $request): JsonResponse
    {
        return response()->json($this->dayReport($request));
    }

    public function exportDay(Request $request, DailyTodayExporter $exporter): BinaryFileResponse
    {
        $report = $this->dayReport($request);
        $path = tempnam(sys_get_temp_dir(), 'daily-report').'.xlsx';
        $exporter->write($report, $path);

        return response()->download($path, "daily-report-{$report['date']}.xlsx", [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    private function dayReport(Request $request): array
    {
        $filters = $request->validate([
            'date' => ['nullable', 'date_format:Y-m-d'], 'batch_id' => ['nullable', 'integer'], 'campus_id' => ['nullable', 'integer'],
        ]);
        $campus = isset($filters['campus_id']) ? (int) $filters['campus_id'] : null;
        $campuses = $request->user()->campusIds();
        abort_if($campus !== null && $campuses !== null && ! in_array($campus, $campuses, true), 403, 'This campus is not one of yours.');

        return (new DailyStatistics(null, isset($filters['batch_id']) ? (int) $filters['batch_id'] : null, $campus, $campuses))->day($filters['date'] ?? null);
    }

    public function telegram(Request $request): JsonResponse
    {
        $this->wholeSchoolOnly($request);

        return response()->json([...DailyStatisticsSender::settings(), 'send_at' => config('students.daily_statistics.send_at')]);
    }

    public function saveTelegram(Request $request): JsonResponse
    {
        $this->wholeSchoolOnly($request);
        // A phone number or a Telegram @username, as for a parent's Telegram.
        $data = $request->validate(['to' => ['present', 'nullable', 'string', 'max:64', 'regex:/^(\+?[\d\s]{8,}|@?[A-Za-z]\w{3,31})$/'], 'enabled' => ['required', 'boolean']]);
        DailyStatisticsSender::save((string) $data['to'], (bool) $data['enabled'], $request->user()->id);

        return $this->telegram($request);
    }

    public function sendNow(Request $request, DailyStatisticsSender $sender): Response
    {
        $this->wholeSchoolOnly($request);
        try {
            $sender->send(DailyStatisticsSender::settings()['to']);
        } catch (\RuntimeException $e) {
            throw ValidationException::withMessages(['to' => $e->getMessage()]);
        }

        return response()->noContent();
    }

    /** The message holds every campus, so a user limited to some campuses neither sees nor sends it. */
    private function wholeSchoolOnly(Request $request): void
    {
        abort_if($request->user()->campusIds() !== null, 403, 'Only a user of all campuses can set up the Telegram report.');
    }
}
