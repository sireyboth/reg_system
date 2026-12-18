<?php

namespace App\Services\IdCards;

use App\Models\Student;
use App\Models\StudentTermRecord;
use Illuminate\Database\Eloquent\Builder;

/**
 * Whether a student's ID card is valid, in one place for the staff list, printing, the student
 * portal and the QR scan.
 *
 * A card is valid while the student studies this semester: the status of their current semester
 * is one of the Monthly Report's active statuses (Active, Re-enrolled, Campus Move In, Unpaid; see
 * config/students.php monthly_report.active), and they have a major, shift and campus. A student
 * who dropped out, deferred, moved out, graduated or has no current semester has an invalid card.
 */
final class CardValidity
{
    /** Semester statuses that make a card valid. */
    public static function statuses(): array
    {
        return (array) config('students.monthly_report.active');
    }

    /**
     * Adds `current_term_status` to every student of the query: the status of the newest term record
     * for their current year and semester. One subquery, so a whole list costs no extra queries.
     */
    public static function withCurrentStatus(Builder $query): Builder
    {
        if ($query->getQuery()->columns === null) {
            $query->select('students.*');
        }

        return $query->addSelect(['current_term_status' => self::currentStatusQuery()]);
    }

    /** Only students whose card is valid (`$valid` true) or invalid (false). */
    public static function filter(Builder $query, bool $valid): Builder
    {
        $status = self::currentStatusQuery();
        $statuses = self::statuses();
        $placeholders = implode(', ', array_fill(0, count($statuses), '?'));

        // coalesce: a student without a current term record has no status, which must count as
        // invalid (a plain `not in` would drop them from both lists).
        $sql = 'students.major_id is not null and students.shift_id is not null and students.campus_id is not null'
            ." and coalesce(({$status->toSql()}), '') in ({$placeholders})";

        return $query->whereRaw($valid ? "({$sql})" : "not ({$sql})", [...$status->getBindings(), ...$statuses]);
    }

    /** Status of the student's current semester, or null when there is none. */
    public static function currentStatus(Student $student): ?string
    {
        if (array_key_exists('current_term_status', $student->getAttributes())) {
            return $student->getAttribute('current_term_status');
        }
        if (! $student->current_year_level || ! $student->current_semester) {
            return null;
        }

        return $student->termRecords()->reorder()
            ->where('year_level', $student->current_year_level)
            ->where('semester', $student->current_semester)
            ->orderByDesc('id')
            ->value('status');
    }

    public static function isValid(Student $student): bool
    {
        if (! $student->major_id || ! $student->shift_id || ! $student->campus_id) {
            return false;
        }

        return in_array(self::currentStatus($student), self::statuses(), true);
    }

    private static function currentStatusQuery(): Builder
    {
        return StudentTermRecord::query()
            ->select('status')
            ->whereColumn('student_term_records.student_id', 'students.id')
            ->whereColumn('student_term_records.year_level', 'students.current_year_level')
            ->whereColumn('student_term_records.semester', 'students.current_semester')
            ->orderByDesc('student_term_records.id')
            ->limit(1);
    }
}
