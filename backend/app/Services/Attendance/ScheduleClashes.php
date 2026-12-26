<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use Illuminate\Support\Collection;

/**
 * Finds classes at the same time with the same lecturer, or in the same room of the same campus.
 * It only warns: two groups are sometimes taught together in one room, so the office may save anyway.
 */
class ScheduleClashes
{
    /**
     * The classes that clash with this one. The class may be unsaved. Every campus is searched, because a
     * lecturer may teach at two.
     *
     * @return list<array{type: 'lecturer'|'room', class_id: int, message: string}>
     */
    public function of(AttendanceClass $class): array
    {
        if (! $class->lecturer_id && ! $this->room($class)) {
            return [];
        }
        $others = AttendanceClass::query()->with('lecturer')
            ->when($class->id, fn ($q, $id) => $q->whereKeyNot($id))
            ->whereDate('starts_on', '<=', $class->ends_on)->whereDate('ends_on', '>=', $class->starts_on)
            ->where(fn ($q) => $q
                ->when($class->lecturer_id, fn ($w, $id) => $w->orWhere('lecturer_id', $id))
                ->when($this->room($class), fn ($w, $room) => $w->orWhere(fn ($r) => $r->where('campus_id', $class->campus_id)->whereRaw('lower(trim(room)) = ?', [$room]))))
            ->get();

        return $this->between($class, $others);
    }

    /**
     * The same subject for the same students, which the office already set up but gave to nobody: the lecturer
     * should ask for that class instead of making a second one.
     *
     * @return list<array{type: 'same', class_id: int, message: string}>
     */
    public function unassignedTwin(AttendanceClass $class): array
    {
        $twin = AttendanceClass::query()->whereNull('lecturer_id')
            ->where($class->only(['campus_id', 'batch_id', 'shift_id', 'year_level', 'semester']))
            ->whereRaw('lower(trim(subject)) = ?', [mb_strtolower(trim((string) $class->subject))])
            ->whereDate('starts_on', '<=', $class->ends_on)->whereDate('ends_on', '>=', $class->starts_on)->first();

        return $twin ? [['type' => 'same', 'class_id' => $twin->id, 'message' => "The Registrar's Office already set up {$twin->subject} for this batch and shift, without a lecturer. Ask them to give it to you."]] : [];
    }

    /**
     * Every clash inside a list of classes.
     *
     * @param  Collection<int, AttendanceClass>  $classes  with their lecturer loaded
     * @return array<int, list<array{type: 'lecturer'|'room', class_id: int, message: string}>> by class id
     */
    public function among(Collection $classes): array
    {
        // Only classes that share a lecturer or a room are compared, not every pair of the timetable.
        $byLecturer = $classes->whereNotNull('lecturer_id')->groupBy('lecturer_id');
        $byRoom = $classes->filter(fn ($c) => $this->room($c) !== null)->groupBy(fn ($c) => $c->campus_id.'|'.$this->room($c));

        return $classes->mapWithKeys(fn ($c) => [$c->id => $this->between($c, collect()
            ->concat($c->lecturer_id ? $byLecturer[$c->lecturer_id] : [])
            ->concat($this->room($c) !== null ? $byRoom[$c->campus_id.'|'.$this->room($c)] : [])
            ->unique('id'))])->all();
    }

    private function between(AttendanceClass $class, Collection $others): array
    {
        $found = [];
        foreach ($others as $other) {
            if ($other->id === $class->id || ! $this->sameTime($class, $other)) {
                continue;
            }
            $what = $other->subject.' ('.substr((string) $other->start_time, 0, 5).' - '.substr((string) $other->end_time, 0, 5).')';
            if ($class->lecturer_id && (int) $class->lecturer_id === (int) $other->lecturer_id) {
                $found[] = ['type' => 'lecturer', 'class_id' => $other->id, 'message' => ($other->lecturer?->name_en ?? 'This lecturer')." already teaches {$what} at this time."];
            }
            if ($this->room($class) !== null && (int) $class->campus_id === (int) $other->campus_id && $this->room($class) === $this->room($other)) {
                $found[] = ['type' => 'room', 'class_id' => $other->id, 'message' => "Room {$other->room} is used by {$what} at this time."];
            }
        }

        return $found;
    }

    /** A common weekday, overlapping hours and overlapping terms. One class may start when the other ends. */
    private function sameTime(AttendanceClass $a, AttendanceClass $b): bool
    {
        $time = fn ($t) => substr((string) $t, 0, 5);

        return array_intersect((array) $a->weekdays, (array) $b->weekdays) !== []
            && $time($a->start_time) < $time($b->end_time) && $time($b->start_time) < $time($a->end_time)
            && $a->starts_on <= $b->ends_on && $b->starts_on <= $a->ends_on;
    }

    private function room(AttendanceClass $class): ?string
    {
        return mb_strtolower(trim((string) $class->room)) ?: null;
    }
}
