<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Services\Reports\EnrollmentByYear;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** "Students by Year": studying now by group and year level, and each batch semester by semester. */
class EnrollmentByYearController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'major_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
        ]);

        return response()->json((new EnrollmentByYear($filters))->toArray());
    }
}
