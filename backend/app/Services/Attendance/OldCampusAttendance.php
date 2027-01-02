<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\StudentRetake;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Attendance a student has at the campus they moved away from (Campus Transfer) in the same semester.
 *
 * Registrar's rule (2026-12-30): absences of the same subject count together with the new class, so moving
 * campus does not set a student's warnings back to zero. Only the absences and their alert are added; the
 * marks and the attendance score of the new class stay its own.
 */
class OldCampusAttendance
{
    /**
     * @param  list<int>  $studentIds
     * @return array<int, list<array<string, mixed>>> student id => one entry per class they left, see of()
     */
    public static function ofTerm(array $studentIds, int $yearLevel, int $semester): array
    {
        return self::of(DB::table('attendance_class_students as cs')->join('attendance_classes as c', 'c.id', '=', 'cs.attendance_class_id')
            ->whereNull('c.deleted_at')->whereNotNull('cs.campus_transfer_id')->whereNotNull('cs.left_on')->whereIn('cs.student_id', $studentIds)
            ->where('c.year_level', $yearLevel)->where('c.semester', $semester)
            ->get(['cs.student_id', 'cs.attendance_class_id', 'cs.left_on']));
    }

    /**
     * Absences to add for each student of a class: those of the same subject at the old campus.
     *
     * @param  list<int>  $studentIds
     * @return array<int, int> student id => absences
     */
    public static function absencesInto(AttendanceClass $class, array $studentIds): array
    {
        return array_map(fn (array $entries) => self::absences($entries, $class->subject), self::ofTerm($studentIds, (int) $class->year_level, (int) $class->semester));
    }

    /** @param  list<array<string, mixed>>  $entries  of one student */
    public static function absences(array $entries, ?string $subject): int
    {
        return array_sum(array_map(fn (array $e) => self::sameSubject($e['subject'], $subject) ? $e['absences'] : 0, $entries));
    }

    public static function sameSubject(?string $a, ?string $b): bool
    {
        $key = fn (?string $subject) => mb_strtolower((string) StudentRetake::normalizeSubject($subject));

        return $key($a) !== '' && $key($a) === $key($b);
    }

    /**
     * @param  Collection<int, object>  $links  class lines (student_id, attendance_class_id, left_on) with left_on set
     * @return array<int, list<array<string, mixed>>> student id =>
     */
    public static function of(Collection $links): array
    {
        if ($links->isEmpty()) {
            return [];
        }
        $classes = AttendanceClass::query()->with('campus:id,name_en,name_kh')->whereIn('id', $links->pluck('attendance_class_id'))->get()->keyBy('id');
        // Marks up to the day they left: a move recorded late must not bring absences from after it.
        $marks = DB::table('attendance_records as r')->join('attendance_sessions as s', 's.id', '=', 'r.attendance_session_id')
            ->join('attendance_class_students as cs', fn ($j) => $j->on('cs.attendance_class_id', '=', 's.attendance_class_id')->on('cs.student_id', '=', 'r.student_id'))
            ->whereIn('cs.student_id', $links->pluck('student_id')->unique())->whereIn('s.attendance_class_id', $classes->keys())
            ->whereColumn('s.date', '<=', 'cs.left_on')
            ->groupBy('s.attendance_class_id', 'r.student_id', 'r.status')
            ->get(['s.attendance_class_id as class_id', 'r.student_id', 'r.status', DB::raw('count(*) as n')])
            ->groupBy(fn ($r) => "{$r->class_id}-{$r->student_id}");

        $result = [];
        foreach ($links as $link) {
            $class = $classes[$link->attendance_class_id] ?? null;
            $mine = $marks["{$link->attendance_class_id}-{$link->student_id}"] ?? null;
            if (! $class || ! $mine) {
                continue; // nothing was marked there
            }
            $totals = AbsenceRules::totals($mine->pluck('n', 'status'));
            $result[$link->student_id][] = [
                'class_id' => $class->id,
                'subject' => $class->subject,
                'campus' => ['name_en' => $class->campus?->name_en, 'name_kh' => $class->campus?->name_kh],
                'left_on' => substr((string) $link->left_on, 0, 10),
                'totals' => $totals,
                'absences' => AbsenceRules::absences($totals),
            ];
        }

        return $result;
    }
}
