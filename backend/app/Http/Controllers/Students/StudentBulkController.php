<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Models\Student;
use App\Support\StudentDuplicates;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * Actions on many students at once, from the ticked rows of the student list.
 * Each student is saved one by one (not a mass UPDATE) so the activity log and status history
 * record every change exactly as a single edit would. The campus scope still applies: ids from
 * another campus are simply not found and count as skipped.
 *
 * Routes are guarded by permission:students.* middleware in routes/api.php.
 */
class StudentBulkController extends Controller
{
    /** Most rows one request may touch; the list shows at most 200 per page. */
    public const MAX_IDS = 1000;

    public function status(Request $request): JsonResponse
    {
        $data = $request->validate([
            ...$this->idRules(),
            'status' => ['required', 'string', Rule::exists('lookup_options', 'code')->where('type', 'student_status')],
            'reason' => ['nullable', 'string', 'max:255'],
            'effective_date' => ['nullable', 'date'],
        ]);
        $userId = $request->user()->id;

        $students = $this->students($data['ids']);
        $updated = 0;
        $skipped = [];

        DB::transaction(function () use ($students, $data, $userId, &$updated, &$skipped) {
            foreach ($students as $student) {
                if ($student->status === $data['status']) {
                    continue; // Already there: nothing to log.
                }

                // The same ID + status + major may only exist once.
                $clash = StudentDuplicates::find($student->student_code, $data['status'], $student->major_id, $student->id);
                if ($clash) {
                    $skipped[] = ['id' => $student->id, 'student_code' => $student->student_code, 'message' => StudentDuplicates::message($clash)];

                    continue;
                }

                $oldStatus = $student->status;
                $student->fill(['status' => $data['status'], 'updated_by' => $userId])->save();
                $student->logStatusChange($oldStatus, $data['reason'] ?? null, $data['effective_date'] ?? null, $userId);
                $updated++;
            }
        });

        return $this->result($data['ids'], $students, $updated, $skipped);
    }

    /** Soft delete, like the single delete: records stay and can be restored. */
    public function destroy(Request $request): JsonResponse
    {
        $data = $request->validate($this->idRules());

        $students = $this->students($data['ids']);
        DB::transaction(fn () => $students->each->delete());

        return $this->result($data['ids'], $students, $students->count(), []);
    }

    public function restore(Request $request): JsonResponse
    {
        $data = $request->validate($this->idRules());

        $students = $this->students($data['ids'], fn (Builder $q) => $q->onlyTrashed());
        $restored = 0;
        $skipped = [];

        DB::transaction(function () use ($students, &$restored, &$skipped) {
            foreach ($students as $student) {
                $clash = StudentDuplicates::find($student->student_code, $student->status, $student->major_id, $student->id);
                if ($clash) {
                    $skipped[] = ['id' => $student->id, 'student_code' => $student->student_code, 'message' => StudentDuplicates::message($clash)];

                    continue;
                }
                $student->restore();
                $restored++;
            }
        });

        return $this->result($data['ids'], $students, $restored, $skipped);
    }

    private function idRules(): array
    {
        return [
            'ids' => ['required', 'array', 'min:1', 'max:'.self::MAX_IDS],
            'ids.*' => ['integer', 'distinct'],
        ];
    }

    /** @return Collection<int, Student> */
    private function students(array $ids, ?callable $scope = null): Collection
    {
        return Student::query()
            ->when($scope, $scope)
            ->whereIn('id', $ids)
            ->orderBy('id')
            ->get();
    }

    /**
     * done: rows changed. unchanged: found but already in that state. not_found: deleted meanwhile,
     * or at another campus. skipped: refused, with the reason per row.
     */
    private function result(array $ids, Collection $found, int $done, array $skipped): JsonResponse
    {
        return response()->json([
            'requested' => count($ids),
            'done' => $done,
            'unchanged' => $found->count() - $done - count($skipped),
            'not_found' => count($ids) - $found->count(),
            'skipped' => $skipped,
        ]);
    }
}
