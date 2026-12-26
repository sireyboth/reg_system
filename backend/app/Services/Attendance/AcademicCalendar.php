<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\AttendanceTerm;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Which dates of the academic calendar a class has. The office sets them once per semester; lecturers never type
 * them. A class that uses the dates of the calendar follows it when the office corrects them later.
 */
class AcademicCalendar
{
    /** @var Collection<int, AttendanceTerm>|null  only in a preloaded() copy */
    private ?Collection $terms = null;

    /**
     * The term of a year level and semester: its own dates if the office set some, otherwise those of every year.
     * Without an academic year, the first one whose term is not over yet.
     */
    public function termFor(int $yearLevel, int $semester, ?int $academicYearId = null): ?AttendanceTerm
    {
        $byYear = ($this->terms ?? AttendanceTerm::query()->with('academicYear')->get())->where('semester', $semester)->whereIn('year_level', [0, $yearLevel])
            ->when($academicYearId, fn ($c) => $c->where('academic_year_id', $academicYearId))
            ->groupBy('academic_year_id')
            ->map(fn ($c) => $c->sortByDesc('year_level')->first())
            ->sortBy('starts_on');
        $today = AttendanceClass::localToday()->format('Y-m-d');

        return $academicYearId
            ? $byYear->first()
            : $byYear->first(fn ($t) => ($t->makeup_ends_on ?? $t->ends_on)->format('Y-m-d') >= $today);
    }

    /** A copy that reads the calendar once, to look up many classes. */
    public function preloaded(): self
    {
        $copy = clone $this;
        $copy->terms = AttendanceTerm::query()->with('academicYear')->get();

        return $copy;
    }

    /** The dates a lecturer's new class gets, for each year level and semester that has some. */
    public function upcoming(): array
    {
        $calendar = $this->preloaded();
        $out = [];
        foreach (range(1, (int) config('students.max_year_level')) as $year) {
            foreach (range(1, (int) config('students.semesters_per_year')) as $semester) {
                if ($term = $calendar->termFor($year, $semester)) {
                    $out[] = ['year_level' => $year, 'semester' => $semester, 'academic_year' => $term->academicYear?->name_en, ...$term->dates()];
                }
            }
        }

        return $out;
    }

    /** The term whose dates this class has, or null when its dates were typed by hand. */
    public function termOf(AttendanceClass $class): ?AttendanceTerm
    {
        $term = $this->termFor($class->year_level, $class->semester, $class->academic_year_id);

        return $term && $term->dates() === $this->datesOf($class) ? $term : null;
    }

    /**
     * Save a term, and give its dates to the classes that follow the calendar.
     *
     * @param  array<string, mixed>  $data
     */
    public function save(AttendanceTerm $term, array $data): void
    {
        DB::transaction(function () use ($term, $data) {
            $term->fill($data)->save();

            // Also the classes on the "every year" dates, when their year level gets dates of its own.
            $classes = AttendanceClass::query()
                ->whereIn('attendance_term_id', AttendanceTerm::query()->where($term->only(['academic_year_id', 'semester']))->select('id'))
                ->get();
            foreach ($classes->groupBy('year_level') as $year => $group) {
                if ($this->termFor((int) $year, $term->semester, $term->academic_year_id)?->is($term)) {
                    $this->follow($term, $group);
                }
            }
        });
    }

    /** @param  Collection<int, AttendanceClass>  $classes */
    private function follow(AttendanceTerm $term, Collection $classes): void
    {
        $dates = $term->dates();
        // Students on the list since the first day of the term stay on it since the first day.
        foreach ($classes->groupBy(fn ($c) => $c->starts_on->format('Y-m-d')) as $old => $group) {
            if ($old !== $dates['starts_on']) {
                DB::table('attendance_class_students')->whereIn('attendance_class_id', $group->modelKeys())
                    ->whereDate('joined_on', $old)->update(['joined_on' => $dates['starts_on']]);
            }
        }
        AttendanceClass::query()->whereKey($classes->modelKeys())->update([...$dates, 'attendance_term_id' => $term->id]);
    }

    /** @return array<string, string|null> */
    private function datesOf(AttendanceClass $class): array
    {
        return array_combine(AttendanceTerm::DATES, array_map(fn ($d) => $class->{$d}?->format('Y-m-d'), AttendanceTerm::DATES));
    }
}
