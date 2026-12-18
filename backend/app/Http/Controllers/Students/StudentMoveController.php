<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Services\Students\SemesterMover;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * The "Move students" page: pick a batch + year + semester, preview who moves, then add the next
 * semester to all of them at once. Rules are in SemesterMover.
 *
 * Routes are guarded by permission:student-moves.* in routes/api.php.
 */
class StudentMoveController extends Controller
{
    public const MAX_IDS = 3000;

    public function preview(Request $request, SemesterMover $mover): JsonResponse
    {
        [$from, $to] = $this->placements($request);
        $students = $mover->candidates($from, $to);

        return response()->json([
            'total' => $students->count(),
            'moving' => $students->whereNull('skip_reason')->count(),
            'students' => $students->all(),
        ]);
    }

    public function store(Request $request, SemesterMover $mover): JsonResponse
    {
        [$from, $to] = $this->placements($request);
        $data = $request->validate([
            'status' => ['required', 'string', Rule::exists('lookup_options', 'code')->where('type', 'term_status')],
            'registered_at' => ['required', 'date'],
            'student_ids' => ['required', 'array', 'min:1', 'max:'.self::MAX_IDS],
            'student_ids.*' => ['integer', 'distinct'],
        ]);

        $result = $mover->move($from, $to, $data['student_ids'], $data['status'],
            date('Y-m-d H:i:s', strtotime($data['registered_at'])), $request->user()->id);

        return response()->json($result);
    }

    /** @return array{0: array<string, int|null>, 1: array{year_level: int, semester: int}} */
    private function placements(Request $request): array
    {
        $years = 'between:1,'.config('students.max_year_level');
        $semesters = 'between:1,'.config('students.semesters_per_year');
        $d = $request->validate([
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'year_level' => ['required', 'integer', $years],
            'semester' => ['required', 'integer', $semesters],
            'campus_id' => ['nullable', 'integer'],
            'major_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
            'to_year_level' => ['required', 'integer', $years],
            'to_semester' => ['required', 'integer', $semesters],
        ]);

        // Only forward: moving back would make an older semester the "current" one and confuse the history.
        if ($d['to_year_level'] * 10 + $d['to_semester'] <= $d['year_level'] * 10 + $d['semester']) {
            throw ValidationException::withMessages(['to_semester' => 'Move to a semester after the current one.']);
        }

        return [
            ['batch_id' => (int) $d['batch_id'], 'year_level' => (int) $d['year_level'], 'semester' => (int) $d['semester'],
                'campus_id' => $d['campus_id'] ?? null, 'major_id' => $d['major_id'] ?? null, 'shift_id' => $d['shift_id'] ?? null],
            ['year_level' => (int) $d['to_year_level'], 'semester' => (int) $d['to_semester']],
        ];
    }
}
