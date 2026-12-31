<?php

namespace App\Services\Reports;

use App\Models\Major;
use App\Models\Scopes\CampusScope;
use App\Models\Student;
use App\Models\StudentSnapshot;
use App\Models\StudentTransfer;
use Illuminate\Support\Facades\DB;

/**
 * Saves the student list as it is now as the snapshot of one month. Saving a month again replaces it,
 * so the usual routine is: import the main list of every campus, then save the month.
 *
 * Every campus is saved, whoever presses the button: the report limits what each user sees.
 * Deleted students are left out.
 */
class MonthlySnapshotTaker
{
    private const CHUNK = 1000;

    public function take(string $month, ?int $userId = null, ?string $note = null): StudentSnapshot
    {
        $facultyOf = Major::query()->pluck('faculty_id', 'id')->all();

        return DB::transaction(function () use ($month, $userId, $note, $facultyOf) {
            StudentSnapshot::query()->where('month', $month)->delete();

            $snapshot = StudentSnapshot::create([
                'month' => $month,
                'note' => $note,
                'taken_by' => $userId,
                'taken_at' => now(),
            ]);

            $count = 0;
            Student::query()->withoutGlobalScope(CampusScope::class)
                ->select([
                    'id', 'student_code', 'gender', 'campus_id', 'major_id', 'shift_id', 'batch_id', 'degree_type_id',
                    'current_year_level', 'current_semester', 'status', 'paid_option_id', 'absent_option_id',
                ])
                ->chunkById(self::CHUNK, function ($students) use ($snapshot, $facultyOf, &$count) {
                    $ids = $students->pluck('id')->all();
                    $termStatus = $this->currentTermStatuses($ids);
                    $transfers = array_flip(StudentTransfer::query()->whereIn('student_id', $ids)->pluck('student_id')->all());

                    $rows = $students->map(fn (Student $s) => [
                        'student_snapshot_id' => $snapshot->id,
                        'student_id' => $s->id,
                        'student_code' => $s->student_code,
                        'gender' => $s->gender,
                        'campus_id' => $s->campus_id,
                        'faculty_id' => $facultyOf[$s->major_id] ?? null,
                        'major_id' => $s->major_id,
                        'shift_id' => $s->shift_id,
                        'batch_id' => $s->batch_id,
                        'degree_type_id' => $s->degree_type_id,
                        'year_level' => $s->current_year_level,
                        'semester' => $s->current_semester,
                        'status' => $s->status,
                        'term_status' => $termStatus[$s->id] ?? null,
                        'is_paid' => $s->paid_option_id !== null,
                        'is_absent' => $s->absent_option_id !== null,
                        'is_transfer' => isset($transfers[$s->id]),
                    ])->all();

                    DB::table('student_snapshot_rows')->insert($rows);
                    $count += count($rows);

                    // One more line at each campus a student left for another one: there they are Move Out.
                    $byId = collect($rows)->keyBy('student_id');
                    $movedOut = MovedOutStudents::lines($ids)->map(fn ($m) => [
                        ...$byId[$m->student_id],
                        'campus_id' => $m->campus_id, 'moved_to_campus_id' => $m->moved_to_campus_id, 'shift_id' => $m->shift_id,
                        'year_level' => $m->year_level, 'semester' => $m->semester, 'term_status' => MovedOutStudents::STATUS,
                        'is_paid' => false, 'is_absent' => false, 'is_transfer' => false,
                    ])->all();
                    DB::table('student_snapshot_rows')->insert($movedOut);
                });

            $snapshot->update(['row_count' => $count]);

            return $snapshot;
        });
    }

    /**
     * Status of each student's current semester: the term record matching their current year level and
     * semester (the newest one if there are several).
     *
     * @param  list<int>  $ids
     * @return array<int, string>
     */
    private function currentTermStatuses(array $ids): array
    {
        $rows = DB::table('student_term_records as t')
            ->join('students as s', 's.id', '=', 't.student_id')
            ->whereIn('t.student_id', $ids)
            ->whereColumn('t.year_level', 's.current_year_level')
            ->whereColumn('t.semester', 's.current_semester')
            ->orderBy('t.id')
            ->get(['t.student_id', 't.status']);

        $statuses = [];
        foreach ($rows as $row) {
            $statuses[$row->student_id] = $row->status; // later ids overwrite earlier ones
        }

        return $statuses;
    }
}
