<?php

namespace App\Http\Controllers\Reports;

use App\Http\Controllers\Controller;
use App\Models\ClassRoom;
use App\Services\Reports\StudentsByClass;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** The "Students by class" report and the rooms the registrar assigns in it. */
class StudentsByClassController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'campus_id' => ['nullable', 'integer'],
            'batch_id' => ['nullable', 'integer'],
            'year_level' => ['nullable', 'integer', 'min:1', 'max:10'],
            'semester' => ['nullable', 'integer', 'min:1', 'max:4'],
        ]);

        return response()->json((new StudentsByClass($filters, $request->user()->campusIds()))->toArray());
    }

    /**
     * Sets (or, with an empty room, clears) the room of one major and group in one batch, campus and
     * shift. Giving several majors the same room combines them into one class.
     */
    public function saveRoom(Request $request): JsonResponse
    {
        $data = $request->validate([
            'campus_id' => ['nullable', 'integer', 'exists:campuses,id'],
            'batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'shift_id' => ['required', 'integer', 'exists:shifts,id'],
            'major_id' => ['required', 'integer', 'exists:majors,id'],
            'class_group_id' => ['nullable', 'integer', 'exists:class_groups,id'],
            'room' => ['nullable', 'string', 'max:20'],
        ]);

        // Users limited to some campuses may only set rooms there.
        $campuses = $request->user()->campusIds();
        abort_if($campuses !== null && ! in_array($data['campus_id'], $campuses, true), 403, 'This campus is not one of yours.');

        $slot = collect($data)->only(['campus_id', 'batch_id', 'shift_id', 'major_id', 'class_group_id'])->all();
        $query = ClassRoom::query();
        foreach ($slot as $column => $value) {
            $value === null ? $query->whereNull($column) : $query->where($column, $value);
        }
        $room = trim((string) ($data['room'] ?? ''));

        if ($room === '') {
            $query->delete();

            return response()->json(['room' => null]);
        }

        $record = $query->first() ?? new ClassRoom($slot);
        $record->room = $room;
        $record->save();

        return response()->json(['room' => $record->room]);
    }
}
