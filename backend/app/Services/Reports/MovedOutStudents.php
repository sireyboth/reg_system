<?php

namespace App\Services\Reports;

use Illuminate\Database\Query\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Students a campus lost to another campus of the school (Campus Transfer), for the reports.
 *
 * The student has one record, at the campus where they are now. The campus they left counts them as Campus
 * Move Out through one extra line. In a total that also holds their new campus the extra line is left out:
 * one person, counted once, as Active. So the campuses added together can be more than "All campuses".
 */
class MovedOutStudents
{
    public const STATUS = 'campus_move_out';

    /**
     * One line per student and campus they left and did not come back to, as they were when they left.
     *
     * @param  list<int>|null  $studentIds  only these students
     * @return Collection<int, object> student_id, campus_id (left), moved_to_campus_id (now), shift_id, class_group_id, year_level, semester
     */
    public static function lines(?array $studentIds = null): Collection
    {
        return DB::table('campus_transfers as t')->join('students as s', 's.id', '=', 't.student_id')
            ->whereNull('s.deleted_at')->where('s.class_only', false)
            ->whereColumn('t.from_campus_id', '!=', 's.campus_id')
            ->when($studentIds !== null, fn ($q) => $q->whereIn('t.student_id', $studentIds))
            ->orderBy('t.id')
            ->get(['t.student_id', 't.from_campus_id as campus_id', 's.campus_id as moved_to_campus_id', 't.from_shift_id as shift_id',
                't.from_class_group_id as class_group_id', 't.year_level', 't.semester'])
            ->keyBy(fn ($r) => "{$r->student_id}|{$r->campus_id}") // left twice: the last time counts
            ->values();
    }

    /**
     * The campuses one figure is about: the chosen campus, or all the user may see (null = every campus).
     *
     * @param  list<int>|null  $userCampusIds
     * @return list<int>|null
     */
    public static function view(mixed $chosenCampusId, ?array $userCampusIds): ?array
    {
        return empty($chosenCampusId) ? $userCampusIds : [(int) $chosenCampusId];
    }

    /** Leaves out the extra line of a student whose new campus is part of the same figure. */
    public static function once(Builder $query, ?array $view): Builder
    {
        return $query->where(fn ($q) => $q->whereNull('moved_to_campus_id')
            ->when($view !== null, fn ($w) => $w->orWhereNotIn('moved_to_campus_id', $view)));
    }

    /** The same rule for one row already read. */
    public static function countedElsewhere(object $row, ?array $view): bool
    {
        return $row->moved_to_campus_id !== null && ($view === null || in_array((int) $row->moved_to_campus_id, $view, true));
    }
}
