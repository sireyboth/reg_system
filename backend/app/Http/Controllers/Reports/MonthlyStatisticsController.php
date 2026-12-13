<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\MonthlyStatistics;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The registrar's one-page monthly students statistics. */
class MonthlyStatisticsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'month' => ['nullable', 'date_format:Y-m'],
        ]);

        return response()->json((new MonthlyStatistics($filters))->toArray());
    }
}
