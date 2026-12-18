<?php

namespace App\Services\Students;

use App\Models\Student;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * "Move students": moves the students of one batch who are in one year + semester to a later one,
 * by adding that semester to each student's study history (the same as "Add semester" on the profile,
 * for many students at once).
 *
 * Rules (registrar, 2026-12-18):
 * - Batch, year and semester only choose WHO moves; the batch itself never changes (it is part of the
 *   registration: ID + Major + Batch).
 * - Only students still studying move: their current semester status is one of the Active statuses
 *   (config students.monthly_report.active). Dropout, Deferred, Move Out... stay where they are.
 * - A student who already has the target semester is skipped, never doubled.
 * - Past semesters are never changed; the new semester keeps the student's current group.
 * - The new semester usually starts as Unpaid (still Active); staff mark it Active on the profile once paid.
 *
 * Speed: one INSERT per 500 students instead of one save per student, so a whole batch moves well
 * inside the proxy timeout. The change log gets the same "Semester created" lines a single save writes.
 */
class SemesterMover
{
    private const CHUNK = 500;

    /**
     * The students in the "from" placement, each with the reason it is skipped (null = it moves).
     *
     * @param  array{batch_id: int, year_level: int, semester: int, campus_id?: int|null, major_id?: int|null, shift_id?: int|null}  $from
     * @param  array{year_level: int, semester: int}  $to
     * @return Collection<int, array<string, mixed>>
     */
    public function candidates(array $from, array $to): Collection
    {
        // CampusScope applies: a campus-limited user only ever sees (and moves) their own campuses.
        $students = Student::query()
            ->where('batch_id', $from['batch_id'])
            ->where('current_year_level', $from['year_level'])
            ->where('current_semester', $from['semester'])
            ->when($from['campus_id'] ?? null, fn ($q, $id) => $q->where('campus_id', $id))
            ->when($from['major_id'] ?? null, fn ($q, $id) => $q->where('major_id', $id))
            ->when($from['shift_id'] ?? null, fn ($q, $id) => $q->where('shift_id', $id))
            ->with(['major:id,name_en,code', 'shift:id,name_en', 'campus:id,name_en'])
            ->orderBy('student_code')
            ->get(['id', 'student_code', 'name_en', 'name_kh', 'gender', 'major_id', 'shift_id', 'campus_id', 'class_group_id', 'current_year_level', 'current_semester']);

        $terms = $this->termRecords($students->pluck('id')->all());
        $active = config('students.monthly_report.active');

        return $students->map(function (Student $s) use ($terms, $to, $active) {
            $mine = $terms->get($s->id, collect());
            // The current semester's status (the latest record of that year + semester).
            $current = $mine->where('year_level', $s->current_year_level)->where('semester', $s->current_semester)->sortByDesc('id')->first();
            $status = $current?->status;

            $reason = null;
            if ($mine->contains(fn ($t) => (int) $t->year_level === $to['year_level'] && (int) $t->semester === $to['semester'])) {
                $reason = 'already';
            } elseif (! in_array($status, $active, true)) {
                $reason = 'not_active';
            }

            return [
                'id' => $s->id,
                'student_code' => $s->student_code,
                'name_en' => $s->name_en,
                'name_kh' => $s->name_kh,
                'gender' => $s->gender,
                'major' => $s->major?->name_en,
                'shift' => $s->shift?->name_en,
                'campus' => $s->campus?->name_en,
                'class_group_id' => $s->class_group_id,
                'current_status' => $status,
                'skip_reason' => $reason,
            ];
        })->values();
    }

    /**
     * Adds the target semester to the chosen students that may move. Students not in the "from"
     * placement any more, or not allowed to move, are reported back instead of moved.
     *
     * @param  list<int>  $studentIds
     * @return array{moved: int, skipped: list<array<string, mixed>>}
     */
    public function move(array $from, array $to, array $studentIds, string $status, string $registeredAt, ?int $userId): array
    {
        $chosen = array_flip($studentIds);
        $candidates = $this->candidates($from, $to)->filter(fn ($c) => isset($chosen[$c['id']]));
        $moving = $candidates->whereNull('skip_reason')->values();
        $skipped = $candidates->whereNotNull('skip_reason')->values()->all();

        // Ticked ids that are no longer in this placement (moved by someone else meanwhile, other campus...).
        $found = $candidates->pluck('id')->flip();
        foreach ($studentIds as $id) {
            if (! isset($found[$id])) {
                $skipped[] = ['id' => $id, 'skip_reason' => 'not_found'];
            }
        }

        DB::transaction(function () use ($moving, $to, $status, $registeredAt, $userId) {
            $now = now()->toDateTimeString();
            $morph = (new Student)->getMorphClass();

            foreach ($moving->chunk(self::CHUNK) as $chunk) {
                $ids = $chunk->pluck('id')->all();
                $groups = $chunk->pluck('class_group_id', 'id');

                DB::table('student_term_records')->insert($chunk->map(fn ($c) => [
                    'student_id' => $c['id'], 'academic_year_id' => null,
                    'year_level' => $to['year_level'], 'semester' => $to['semester'],
                    'class_group_id' => $c['class_group_id'], 'status' => $status, 'registered_at' => $registeredAt,
                    'note' => null, 'created_by' => $userId, 'created_at' => $now, 'updated_at' => $now,
                ])->all());

                // The new semester is now each student's latest one (the target is after the current
                // semester), so it becomes the current placement. Same columns syncCurrentPlacement() sets.
                DB::table('students')->whereIn('id', $ids)->update([
                    'current_year_level' => $to['year_level'], 'current_semester' => $to['semester'], 'updated_at' => $now,
                ]);

                // Change log: one "Semester created" line per student, as a single save would write.
                $records = DB::table('student_term_records')->whereIn('student_id', $ids)
                    ->where('year_level', $to['year_level'])->where('semester', $to['semester'])
                    ->get(['id', 'student_id']);
                DB::table('activity_logs')->insert($records->map(fn ($r) => [
                    'subject_type' => $morph, 'subject_id' => $r->student_id, 'record_type' => 'StudentTermRecord', 'record_id' => $r->id,
                    'event' => 'created',
                    'properties' => json_encode(['new' => [
                        'student_id' => $r->student_id, 'year_level' => $to['year_level'], 'semester' => $to['semester'],
                        'class_group_id' => $groups[$r->student_id] ?? null, 'status' => $status, 'registered_at' => $registeredAt,
                        'note' => 'Moved with "Move students"',
                    ]]),
                    'causer_id' => $userId, 'created_at' => $now,
                ])->all());
            }
        });

        return ['moved' => $moving->count(), 'skipped' => $skipped];
    }

    /** @return Collection<int, Collection> student id => term records */
    private function termRecords(array $ids): Collection
    {
        return collect(array_chunk($ids, 1000))
            ->flatMap(fn ($chunk) => DB::table('student_term_records')->whereIn('student_id', $chunk)
                ->get(['id', 'student_id', 'year_level', 'semester', 'status']))
            ->groupBy('student_id');
    }
}
