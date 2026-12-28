<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\Holiday;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The office's changes to the public holidays; they are read with the calendar (AcademicEventController). */
class HolidayController extends Controller
{
    public function store(Request $request): JsonResponse
    {
        return response()->json(['data' => Holiday::create($this->validated($request))], 201);
    }

    public function update(Request $request, Holiday $holiday): JsonResponse
    {
        $holiday->update($this->validated($request, $holiday));

        return response()->json(['data' => $holiday]);
    }

    public function destroy(Holiday $holiday): JsonResponse
    {
        $holiday->delete();

        return response()->json(['message' => 'Removed.']);
    }

    private function validated(Request $request, ?Holiday $holiday = null): array
    {
        $data = $request->validate([
            // whereDate: SQLite keeps a time on a date column, so a plain unique rule would miss the same day.
            'date' => ['required', 'date_format:Y-m-d', function (string $attribute, mixed $value, \Closure $fail) use ($holiday) {
                if (Holiday::query()->whereDate('date', $value)->whereKeyNot($holiday?->id ?? 0)->exists()) {
                    $fail('This day is already a holiday.');
                }
            }],
            'name_en' => ['required', 'string', 'max:200'],
            'name_km' => ['required', 'string', 'max:200'],
        ]);

        return [...$data, 'updated_by' => $request->user()->id];
    }
}
