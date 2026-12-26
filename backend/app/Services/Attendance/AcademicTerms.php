<?php

namespace App\Services\Attendance;

use App\Models\AcademicYear;
use App\Models\Attendance\AcademicEvent;
use App\Models\Attendance\AttendanceTerm;
use Illuminate\Support\Collection;

/**
 * Makes the semester dates that classes follow out of the calendar's events, so a date is typed once.
 * A semester needs a start and an end; make-up weeks are used only when both make sense.
 */
class AcademicTerms
{
    public function __construct(private AcademicCalendar $calendar) {}

    /** After events of this batch and semester changed. */
    public function sync(int $batchId, int $yearLevel, int $semester, ?int $userId): void
    {
        if ($yearLevel === 0 || $semester === 0) {
            return;
        }
        $key = ['batch_id' => $batchId, 'year_level' => $yearLevel, 'semester' => $semester];
        $wanted = AcademicEvent::query()->where($key)->whereIn('kind', ['term', 'makeup'])->get()
            ->groupBy(fn (AcademicEvent $e) => "{$e->study}|{$e->intake}")
            ->map(fn (Collection $events) => $this->dates($events))
            ->filter();

        $existing = AttendanceTerm::query()->where($key)->get()->keyBy(fn (AttendanceTerm $t) => "{$t->study}|{$t->intake}");
        $years = AcademicYear::query()->get();
        foreach ($wanted as $group => $dates) {
            [$study, $intake] = explode('|', $group);
            $term = $existing[$group] ?? new AttendanceTerm([...$key, 'study' => $study, 'intake' => (int) $intake]);
            $year = $years->first(fn (AcademicYear $y) => $y->start_date && $y->end_date
                && $y->start_date->format('Y-m-d') <= $dates['starts_on'] && $y->end_date->format('Y-m-d') >= $dates['starts_on']);
            $this->calendar->save($term, [...$dates, 'academic_year_id' => $year?->id, 'updated_by' => $userId]);
        }
        // Classes of a removed semester keep the dates they have (the foreign key clears their link).
        $existing->diffKeys($wanted)->each->delete();
    }

    /** @param  Collection<int, AcademicEvent>  $events  of one group of students */
    private function dates(Collection $events): ?array
    {
        $date = fn (string $kind, string $phase) => $events->first(fn ($e) => $e->kind === $kind && $e->phase === $phase)?->date->format('Y-m-d');
        [$start, $end, $from, $to] = [$date('term', 'start'), $date('term', 'end'), $date('makeup', 'start'), $date('makeup', 'end')];
        if (! $start || ! $end || $end <= $start) {
            return null;
        }
        $makeup = $from && $to && $from >= $end && $to >= $from;

        return ['starts_on' => $start, 'ends_on' => $end, 'makeup_starts_on' => $makeup ? $from : null, 'makeup_ends_on' => $makeup ? $to : null];
    }
}
