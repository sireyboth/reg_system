<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceRecord;
use App\Models\User;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;

/** Saves many marks of one class at once (LecturerSheetImporter), with the class days they need. */
class AttendanceMarks
{
    public function __construct(private AttendanceSessions $sessions) {}

    /**
     * Only adds: a mark already in the system stays as it is, so an old sheet never undoes a QR scan or a correction.
     *
     * @param  list<array{student: object, date: string, period: int, status: string, kind: ?string, kind_note: ?string}>  $marks
     * @return array{added: int, same: int, kept: int} kept: different in the system
     */
    public function add(AttendanceClass $class, array $marks, User $user): array
    {
        $ids = $class->sessions()->get(['id', 'date'])->mapWithKeys(fn ($s) => [CarbonImmutable::parse($s->date)->format('Y-m-d') => $s->id])->all();
        $records = AttendanceRecord::query()->whereIn('attendance_session_id', array_values($ids))->get(['attendance_session_id', 'student_id', 'period', 'status'])
            ->mapWithKeys(fn ($r) => ["{$r->attendance_session_id}-{$r->student_id}-{$r->period}" => $r->status]);
        $report = ['added' => 0, 'same' => 0, 'kept' => 0];
        $now = now();
        $rows = [];
        foreach ($marks as $mark) {
            $ids[$mark['date']] ??= $this->sessions->addByHand($class, $mark['date'], $user, ['kind' => $mark['kind'], 'kind_note' => $mark['kind_note']])->id;
            $old = $records["{$ids[$mark['date']]}-{$mark['student']->id}-{$mark['period']}"] ?? null;
            if ($old !== null) {
                $report[$old === $mark['status'] ? 'same' : 'kept']++;

                continue;
            }
            $report['added']++;
            $rows[] = [
                'attendance_session_id' => $ids[$mark['date']], 'student_id' => $mark['student']->id, 'period' => $mark['period'],
                'status' => $mark['status'], 'source' => 'manual', 'changed_by' => $user->id, 'created_at' => $now, 'updated_at' => $now,
            ];
        }
        foreach (array_chunk($rows, 500) as $chunk) {
            DB::table('attendance_records')->insert($chunk);
        }

        return $report;
    }
}
