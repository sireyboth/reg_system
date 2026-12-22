<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/**
 * Three majors were renamed from B24 on; the older batches (B19-B23) keep studying under the old name
 * (registrar, 2026-12-21). Until now every batch sat under the new name, so this adds the old majors
 * (same faculty) and moves the older batches' records to them: students (deleted ones too, as they still
 * hold their ID + Major + Batch), class rooms, attendance classes and the saved monthly snapshot rows,
 * so past months group the same students the same way as the current report.
 *
 * Signed contracts keep their own copy of the major and are not touched.
 * The same lists are in config students.legacy_major_names, which the Excel import uses. They are written
 * out here because a migration must keep doing what it did when it ran, even if the config changes later.
 */
return new class extends Migration
{
    private const BATCHES = ['B19', 'B20', 'B21', 'B22', 'B23'];

    // new name => old name
    private const NAMES = [
        'Computer Networking and Cybersecurity' => 'Computer Networking',
        'Teaching English to Speakers of Other Languages' => 'TESOL',
        'Hotel Tourism Management' => 'Tourism',
    ];

    public function up(): void
    {
        $batchIds = $this->batchIds();

        DB::transaction(function () use ($batchIds) {
            foreach (self::NAMES as $newName => $oldName) {
                $new = $this->major($newName);
                if (! $new) {
                    continue; // A database without this major has nothing to move.
                }

                $oldId = $this->major($oldName)?->id ?? DB::table('majors')->insertGetId([
                    'name_en' => $oldName,
                    'faculty_id' => $new->faculty_id,
                    'is_active' => true,
                    'sort_order' => $new->sort_order,
                    'created_at' => now(),
                    'updated_at' => now(),
                ]);

                $this->move($new->id, $oldId, $batchIds);
            }
        });
    }

    public function down(): void
    {
        $batchIds = $this->batchIds();

        DB::transaction(function () use ($batchIds) {
            foreach (self::NAMES as $newName => $oldName) {
                $new = $this->major($newName);
                $old = $this->major($oldName);
                if (! $new || ! $old) {
                    continue;
                }

                $this->move($old->id, $new->id, $batchIds);

                // Remove the old major only when nothing else uses it any more.
                $inUse = DB::table('students')->where('major_id', $old->id)->exists()
                    || DB::table('class_rooms')->where('major_id', $old->id)->exists()
                    || DB::table('attendance_classes')->where('major_id', $old->id)->exists()
                    || DB::table('student_transfers')->where('new_major_id', $old->id)->exists();
                if (! $inUse) {
                    DB::table('chart_colors')->where('subject_type', 'major')->where('subject_id', $old->id)->delete();
                    DB::table('majors')->where('id', $old->id)->delete();
                }
            }
        });
    }

    /** @param list<int> $batchIds */
    private function move(int $fromId, int $toId, array $batchIds): void
    {
        if ($batchIds === []) {
            return;
        }

        // One registration = Student ID + Major + Batch. Stop rather than break that rule.
        $clashes = DB::table('students as a')
            ->join('students as b', function ($join) use ($toId) {
                $join->on('b.student_code', '=', 'a.student_code')
                    ->on('b.batch_id', '=', 'a.batch_id')
                    ->where('b.major_id', $toId);
            })
            ->where('a.major_id', $fromId)
            ->whereIn('a.batch_id', $batchIds)
            ->limit(10)
            ->pluck('a.student_code');
        if ($clashes->isNotEmpty()) {
            throw new RuntimeException('These students are already registered under both majors in the same batch; fix them first: '.$clashes->implode(', '));
        }

        foreach (['students', 'class_rooms', 'attendance_classes', 'student_snapshot_rows'] as $table) {
            DB::table($table)->where('major_id', $fromId)->whereIn('batch_id', $batchIds)->update(['major_id' => $toId]);
        }
    }

    /** @return list<int> */
    private function batchIds(): array
    {
        return DB::table('batches')
            ->where(fn ($q) => $q->whereIn(DB::raw('upper(code)'), self::BATCHES)->orWhereIn(DB::raw('upper(name_en)'), self::BATCHES))
            ->pluck('id')->all();
    }

    private function major(string $name): ?object
    {
        return DB::table('majors')->whereRaw('lower(name_en) = ?', [mb_strtolower($name)])->first();
    }
};
