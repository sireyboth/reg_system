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
     * The semester dates a class gets: those of its batch (its weekday or weekend students), else the ones
     * typed for every batch. Null when there are none, or when the batch has two intakes and none was chosen:
     * never guess which.
     *
     * @param  list<int|string>  $weekdays  the class days (ISO, 6 and 7 = weekend)
     */
    public function termFor(int $yearLevel, int $semester, ?int $academicYearId = null, ?int $batchId = null, array $weekdays = [], ?int $intake = null): ?AttendanceTerm
    {
        $own = $this->batchTerms($batchId, $yearLevel, $semester, $weekdays);
        if ($own->isNotEmpty()) {
            $own = $intake === null ? $own : $own->where('intake', $intake);

            return $own->count() === 1 ? $own->first() : null;
        }

        // For every batch: this year level's dates before those of every year.
        // Without an academic year, the first one whose term is not over yet.
        $byYear = $this->all()->where('batch_id', 0)->where('semester', $semester)->whereIn('year_level', [0, $yearLevel])
            ->when($academicYearId, fn ($c) => $c->where('academic_year_id', $academicYearId))
            ->groupBy('academic_year_id')
            ->map(fn ($c) => $c->sortByDesc('year_level')->first())
            ->sortBy('starts_on');
        $today = AttendanceClass::localToday()->format('Y-m-d');

        return $academicYearId
            ? $byYear->first()
            : $byYear->first(fn ($t) => ($t->makeup_ends_on ?? $t->ends_on)->format('Y-m-d') >= $today);
    }

    /** The semester dates of one batch from the calendar, one for each intake. @return Collection<int, AttendanceTerm> */
    public function batchTerms(?int $batchId, int $yearLevel, int $semester, array $weekdays): Collection
    {
        if (! $batchId) {
            return collect();
        }
        $study = array_intersect(array_map('intval', $weekdays), [6, 7]) ? 'weekend' : 'weekday';

        return $this->all()->where('batch_id', $batchId)->where('year_level', $yearLevel)->where('semester', $semester)
            ->whereIn('study', ['', $study])->values();
    }

    /** @return Collection<int, AttendanceTerm> */
    private function all(): Collection
    {
        return $this->terms ?? AttendanceTerm::query()->with('academicYear')->get();
    }

    /** A copy that reads the calendar once, to look up many classes. */
    public function preloaded(): self
    {
        $copy = clone $this;
        $copy->terms = AttendanceTerm::query()->with('academicYear')->get();

        return $copy;
    }

    /** Every semester that is not over, for the lecturer's "New class" form. */
    public function upcoming(): array
    {
        $today = AttendanceClass::localToday()->format('Y-m-d');

        return $this->all()->filter(fn (AttendanceTerm $t) => ($t->makeup_ends_on ?? $t->ends_on)->format('Y-m-d') >= $today)
            ->sortBy('starts_on')->values()
            ->map(fn (AttendanceTerm $t) => [
                ...$t->only(['id', 'batch_id', 'study', 'intake', 'year_level', 'semester', 'academic_year_id']),
                'academic_year' => $t->academicYear?->name_en, ...$t->dates(),
            ])->all();
    }

    /** The term whose dates this class has, or null when its dates were typed by hand. */
    public function termOf(AttendanceClass $class): ?AttendanceTerm
    {
        $candidates = $this->batchTerms($class->batch_id, $class->year_level, $class->semester, (array) $class->weekdays)
            ->push($this->termFor($class->year_level, $class->semester, $class->academic_year_id))
            ->filter();

        return $candidates->first(fn (AttendanceTerm $t) => $t->dates() === $this->datesOf($class));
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

            // Also the classes on more general dates (every year, every batch), when theirs get their own.
            $classes = AttendanceClass::query()
                ->whereIn('attendance_term_id', AttendanceTerm::query()->where('semester', $term->semester)->select('id'))
                ->get()
                ->filter(function (AttendanceClass $class) use ($term) {
                    if ($term->batch_id) { // its own followers, and this batch's classes still on dates for every batch
                        return $class->attendance_term_id === $term->id || ($class->batch_id === $term->batch_id
                            && $this->termFor($class->year_level, $class->semester, $class->academic_year_id, $class->batch_id, (array) $class->weekdays)?->is($term));
                    }

                    return $this->termFor($class->year_level, $class->semester, $term->academic_year_id)?->is($term)
                        && (int) $class->academic_year_id === $term->academic_year_id
                        && $this->batchTerms($class->batch_id, $class->year_level, $class->semester, (array) $class->weekdays)->isEmpty();
                });
            $this->follow($term, $classes);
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
