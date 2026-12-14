<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamCandidate;
use App\Models\Exam\ExamDay;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamRegistration;
use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSection;
use App\Models\Exam\ExamTimeSlot;
use Illuminate\Database\QueryException;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Symfony\Component\HttpKernel\Exception\HttpException;

/**
 * Places paid subjects into rooms and seats, checks the schedule for conflicts, and handles the
 * lock and the additions made after it.
 *
 * Rules (the database enforces the first two as unique keys; this class checks them first so the
 * registrar gets a reason instead of an error):
 *  - one student cannot sit two exams in the same day + time slot (slots never overlap);
 *  - one seat in a room + day + time slot holds one student;
 *  - seats run 1..room capacity, so a room is never over capacity;
 *  - only paid subjects are placed.
 */
class ExamScheduler
{
    /**
     * Places the waiting (paid, unplaced) registrations of one subject + lecturer into a day and time slot.
     *
     * @param  list<int>  $roomIds  rooms to fill, in order; empty = rooms already holding this subject at that time, then every active room
     * @param  list<int>|null  $registrationIds  only these registrations (null = all waiting ones of the subject + lecturer)
     * @return array{placed: int, skipped: list<array{registration_id: int, student_code: string, full_name: string, reason: string}>}
     */
    public function place(ExamPeriod $period, int $subjectId, ?int $lecturerId, int $dayId, int $slotId, array $roomIds = [], ?array $registrationIds = null, ?int $userId = null): array
    {
        $this->ensureDraft($period);
        $day = ExamDay::where('exam_period_id', $period->id)->findOrFail($dayId);
        $slot = ExamTimeSlot::where('exam_period_id', $period->id)->findOrFail($slotId);

        return $this->transaction(function () use ($period, $subjectId, $lecturerId, $day, $slot, $roomIds, $registrationIds, $userId) {
            $registrations = $this->waitingQuery($period)
                ->where('exam_subject_id', $subjectId)
                ->when($lecturerId, fn ($q) => $q->where('lecturer_id', $lecturerId), fn ($q) => $q->whereNull('lecturer_id'))
                ->when($registrationIds !== null, fn ($q) => $q->whereIn('exam_registrations.id', $registrationIds))
                ->with('candidate')
                ->get()
                ->sortBy(fn (ExamRegistration $r) => mb_strtolower($r->candidate->full_name).'|'.$r->candidate->student_code)
                ->values();

            $rooms = $this->roomOrder($period, $day->id, $slot->id, $subjectId, $lecturerId, $roomIds);

            $placed = 0;
            $skipped = [];
            foreach ($registrations as $registration) {
                $result = $this->placeOne($registration, $day->id, $slot->id, $rooms, false, $userId);
                if (is_string($result)) {
                    $skipped[] = $this->skip($registration, $result);
                } else {
                    $placed++;
                }
            }

            return ['placed' => $placed, 'skipped' => $skipped];
        });
    }

    /**
     * Places every waiting subject automatically (draft only). Subjects go in Subject A-Z, Lecturer A-Z
     * order. Each one takes the first day + time slot where all its students are free and the active
     * rooms have enough seats; a subject already on the board is preferred so its lecturers sit at the
     * same time. If no slot fits everyone, the slot that seats the most students is used and the rest
     * are retried at the next best slot.
     *
     * @return array{placed: int, left: int, skipped: list<array{subject: string, lecturer: ?string, count: int, reason: string}>}
     */
    public function autoSchedule(ExamPeriod $period, ?int $userId = null): array
    {
        $this->ensureDraft($period);
        $days = ExamDay::where('exam_period_id', $period->id)->orderBy('exam_date')->get();
        $slots = ExamTimeSlot::where('exam_period_id', $period->id)->orderBy('start_time')->get();
        $activeRooms = ExamRoom::forPeriod($period)->active()->get();
        abort_if($days->isEmpty() || $slots->isEmpty(), 422, 'Add exam days and time slots in the Setup step first.');
        abort_if($activeRooms->isEmpty(), 422, 'This campus has no active rooms. Add rooms for this campus in Exam Setup first.');
        $capacity = (int) $activeRooms->sum('capacity');
        $roomIds = $activeRooms->pluck('id')->all();

        $placed = 0;
        $skipped = [];
        foreach ($this->waitingGroups($period) as $group) {
            $limit = $days->count() * $slots->count() + 1;
            for ($round = 0; $round < $limit; $round++) {
                $regs = $this->waitingQuery($period)
                    ->where('exam_subject_id', $group['subject_id'])
                    ->when($group['lecturer_id'], fn ($q) => $q->where('lecturer_id', $group['lecturer_id']), fn ($q) => $q->whereNull('lecturer_id'))
                    ->get();
                if ($regs->isEmpty()) {
                    break;
                }

                $held = ExamSection::where('exam_period_id', $period->id)->where('exam_subject_id', $group['subject_id'])
                    ->get(['exam_day_id', 'exam_time_slot_id'])
                    ->map(fn ($s) => $s->exam_day_id.'|'.$s->exam_time_slot_id)->flip();

                // Times already used by this subject first, then every other time in date order.
                $times = [];
                foreach ($days as $day) {
                    foreach ($slots as $slot) {
                        $times[] = ['day' => $day, 'slot' => $slot, 'held' => $held->has($day->id.'|'.$slot->id)];
                    }
                }
                usort($times, fn ($a, $b) => $b['held'] <=> $a['held']); // stable on PHP 8: keeps date order inside each group

                $best = null;
                foreach ($times as $t) {
                    $busy = ExamAssignment::where('exam_day_id', $t['day']->id)->where('exam_time_slot_id', $t['slot']->id)
                        ->whereIn('exam_candidate_id', $regs->pluck('exam_candidate_id'))->pluck('exam_candidate_id')->all();
                    $free = $regs->reject(fn ($r) => in_array($r->exam_candidate_id, $busy, true));
                    $used = ExamAssignment::where('exam_day_id', $t['day']->id)->where('exam_time_slot_id', $t['slot']->id)
                        ->whereIn('exam_room_id', $roomIds)->count();
                    $score = min($free->count(), max(0, $capacity - $used));
                    if ($score > ($best['score'] ?? 0)) {
                        $best = ['score' => $score, 'day' => $t['day'], 'slot' => $t['slot'], 'ids' => $free->take($score)->pluck('id')->all()];
                    }
                    if ($score === $regs->count()) {
                        break;
                    }
                }

                if (! $best) {
                    $skipped[] = ['subject' => $group['subject'], 'lecturer' => $group['lecturer'], 'count' => $regs->count(),
                        'reason' => 'No time slot where these students are free and the rooms have enough seats.'];
                    break;
                }
                $result = $this->place($period, $group['subject_id'], $group['lecturer_id'], $best['day']->id, $best['slot']->id, [], $best['ids'], $userId);
                $placed += $result['placed'];
                if ($result['placed'] === 0) {
                    $skipped[] = ['subject' => $group['subject'], 'lecturer' => $group['lecturer'], 'count' => $regs->count(),
                        'reason' => $result['skipped'][0]['reason'] ?? 'Could not be placed.'];
                    break;
                }
            }
        }

        return ['placed' => $placed, 'left' => $this->waitingQuery($period)->count(), 'skipped' => $skipped];
    }

    /** Takes one student out of the schedule (draft only). An emptied section is removed. */
    public function unassign(ExamAssignment $assignment): void
    {
        $this->ensureDraft($assignment->section->day->period);
        DB::transaction(function () use ($assignment) {
            $section = $assignment->section;
            $assignment->delete();
            if (! $section->assignments()->exists()) {
                $section->delete();
            }
        });
    }

    /** Takes a whole subject-in-a-room out of the schedule (draft only). */
    public function removeSection(ExamSection $section): void
    {
        $this->ensureDraft($section->day->period);
        DB::transaction(function () use ($section) {
            $section->assignments()->delete();
            $section->delete();
        });
    }

    /**
     * Everything that must be fixed before the schedule can be locked, plus warnings that do not block.
     *
     * @return array{problems: list<array{type: string, message: string, section_id?: int, assignment_id?: int}>, warnings: list<array{type: string, message: string}>}
     */
    public function check(ExamPeriod $period): array
    {
        $problems = [];
        $warnings = [];

        $unpaid = ExamAssignment::where('exam_assignments.exam_period_id', $period->id)
            ->join('exam_registrations', 'exam_registrations.id', '=', 'exam_assignments.exam_registration_id')
            ->where('exam_registrations.is_paid', false)
            ->with(['candidate', 'registration.subject'])
            ->get('exam_assignments.*');
        foreach ($unpaid as $a) {
            $problems[] = ['type' => 'unpaid', 'assignment_id' => $a->id,
                'message' => "{$a->candidate->student_code} {$a->candidate->full_name} is placed for {$a->registration->subject->name_en} but that subject is not paid."];
        }

        $rooms = ExamRoom::all()->keyBy('id');
        $labels = $this->slotLabels($period);
        $usage = ExamAssignment::where('exam_period_id', $period->id)
            ->selectRaw('exam_room_id, exam_day_id, exam_time_slot_id, count(*) as used, max(seat_no) as top_seat')
            ->groupBy('exam_room_id', 'exam_day_id', 'exam_time_slot_id')
            ->get();
        foreach ($usage as $u) {
            $room = $rooms[$u->exam_room_id];
            $when = $labels[$u->exam_day_id][$u->exam_time_slot_id] ?? '';
            if ($u->used > $room->capacity || $u->top_seat > $room->capacity) {
                $problems[] = ['type' => 'capacity',
                    'message' => "Room {$room->code} at {$when} has {$u->used} students (highest seat {$u->top_seat}) but only {$room->capacity} seats."];
            }
            if (! $room->is_active) {
                $warnings[] = ['type' => 'inactive_room', 'message' => "Room {$room->code} is marked Not used but has exams at {$when}."];
            }
        }

        // The unique key makes this impossible; checked anyway so a damaged database is caught before printing.
        $double = ExamAssignment::where('exam_period_id', $period->id)
            ->selectRaw('exam_candidate_id, exam_day_id, exam_time_slot_id, count(*) as n')
            ->groupBy('exam_candidate_id', 'exam_day_id', 'exam_time_slot_id')
            ->having('n', '>', 1)
            ->get();
        foreach ($double as $d) {
            $problems[] = ['type' => 'double_booked', 'message' => "A student has {$d->n} exams at ".($labels[$d->exam_day_id][$d->exam_time_slot_id] ?? 'the same time').'.'];
        }

        // A student sits one exam per day + time slot, so more paid subjects than slots can never all fit.
        $capacity = ExamDay::where('exam_period_id', $period->id)->count() * ExamTimeSlot::where('exam_period_id', $period->id)->count();
        $tooMany = ExamRegistration::where('exam_period_id', $period->id)->where('is_paid', true)
            ->selectRaw('exam_candidate_id, count(*) as subjects')
            ->groupBy('exam_candidate_id')
            ->having('subjects', '>', $capacity)
            ->pluck('subjects', 'exam_candidate_id');
        if ($tooMany->isNotEmpty()) {
            $names = ExamCandidate::whereIn('id', $tooMany->keys())->get()->keyBy('id');
            foreach ($tooMany as $candidateId => $subjects) {
                $c = $names[$candidateId];
                $warnings[] = ['type' => 'too_many_subjects',
                    'message' => "{$c->student_code} {$c->full_name} has {$subjects} paid subjects but the period only has {$capacity} exam time".($capacity === 1 ? '' : 's').' (days × time slots). Add an exam day or time slot.'];
            }
        }

        $waiting = $this->waitingQuery($period)->count();
        if ($waiting > 0) {
            $warnings[] = ['type' => 'waiting', 'message' => "{$waiting} paid subject".($waiting === 1 ? ' is' : 's are').' not placed yet.'];
        }

        return ['problems' => $problems, 'warnings' => $warnings];
    }

    public function lock(ExamPeriod $period, int $userId): void
    {
        $this->ensureDraft($period);
        $problems = $this->check($period)['problems'];
        if ($problems) {
            throw new HttpException(422, count($problems).' problem'.(count($problems) === 1 ? '' : 's').' must be fixed before the schedule can be locked.');
        }
        $period->update(['status' => ExamPeriod::STATUS_LOCKED, 'locked_at' => now(), 'locked_by' => $userId]);
    }

    public function unlock(ExamPeriod $period): void
    {
        if ($period->status === ExamPeriod::STATUS_LOCKED) {
            $period->update(['status' => ExamPeriod::STATUS_DRAFT, 'locked_at' => null, 'locked_by' => null]);
        }
    }

    /**
     * Where each subject paid after the lock would go, without saving: the time its subject is
     * already examined, a room with free seats at that time, and the next free seat.
     *
     * @return list<array{registration_id: int, student_code: string, full_name: string, subject: string, lecturer: ?string, ok: bool, reason: ?string, place: ?array}>
     */
    public function previewLateAdditions(ExamPeriod $period): array
    {
        $registrations = $this->waitingQuery($period)->with(['candidate', 'subject', 'lecturer'])->get();
        $reserved = [];

        return $registrations
            ->sortBy(fn ($r) => mb_strtolower($r->subject->name_en).'|'.mb_strtolower($r->candidate->full_name))
            ->map(function (ExamRegistration $r) use ($period, &$reserved) {
                $found = $this->findLatePlace($period, $r, $reserved);
                $row = [
                    'registration_id' => $r->id,
                    'student_code' => $r->candidate->student_code,
                    'full_name' => $r->candidate->full_name,
                    'subject' => $r->subject->name_en,
                    'lecturer' => $r->lecturer?->name_en,
                ];
                if (is_string($found)) {
                    return $row + ['ok' => false, 'reason' => $found, 'place' => null];
                }
                // Hold the seat so the next student in this preview gets a different one.
                $reserved["{$found['room']->id}|{$found['day']->id}|{$found['slot']->id}"][] = $found['seat'];
                $reserved['candidate'][$r->exam_candidate_id][] = "{$found['day']->id}|{$found['slot']->id}";

                return $row + ['ok' => true, 'reason' => null, 'place' => [
                    'date' => $found['day']->exam_date->toDateString(),
                    'time' => $found['slot']->label(),
                    'room' => $found['room']->code,
                    'seat' => $found['seat'],
                ]];
            })
            ->values()
            ->all();
    }

    /** Saves the late additions for the given registrations, re-checking every rule at save time. */
    public function addLate(ExamPeriod $period, array $registrationIds, ?int $userId = null): array
    {
        abort_unless($period->status === ExamPeriod::STATUS_LOCKED, 422, 'Add after lock is only for a locked schedule. While it is a draft, place students on the board.');

        return $this->transaction(function () use ($period, $registrationIds, $userId) {
            $registrations = $this->waitingQuery($period)->whereIn('exam_registrations.id', $registrationIds)->with(['candidate', 'subject'])->get();
            $placed = 0;
            $skipped = [];
            foreach ($registrations as $r) {
                $found = $this->findLatePlace($period, $r);
                if (is_string($found)) {
                    $skipped[] = $this->skip($r, $found);

                    continue;
                }
                $result = $this->placeOne($r, $found['day']->id, $found['slot']->id, collect([$found['room']]), true, $userId);
                is_string($result) ? $skipped[] = $this->skip($r, $result) : $placed++;
            }

            return ['placed' => $placed, 'skipped' => $skipped];
        });
    }

    /** Paid registrations of the period that have no seat yet. */
    public function waitingQuery(ExamPeriod $period)
    {
        return ExamRegistration::query()
            ->where('exam_registrations.exam_period_id', $period->id)
            ->where('is_paid', true)
            ->whereDoesntHave('assignment');
    }

    /**
     * Waiting registrations grouped by subject + lecturer, sorted Subject A-Z then Lecturer A-Z.
     *
     * @return list<array{subject_id: int, subject: string, lecturer_id: ?int, lecturer: ?string, count: int}>
     */
    public function waitingGroups(ExamPeriod $period): array
    {
        return $this->waitingQuery($period)
            ->with(['subject', 'lecturer'])
            ->get()
            ->groupBy(fn ($r) => $r->exam_subject_id.'|'.($r->lecturer_id ?? ''))
            ->map(fn (Collection $g) => [
                'subject_id' => $g[0]->exam_subject_id,
                'subject' => $g[0]->subject->name_en,
                'lecturer_id' => $g[0]->lecturer_id,
                'lecturer' => $g[0]->lecturer?->name_en,
                'count' => $g->count(),
            ])
            ->sortBy(fn ($g) => mb_strtolower($g['subject']).'|'.mb_strtolower($g['lecturer'] ?? ''))
            ->values()
            ->all();
    }

    // ---- internals --------------------------------------------------------------------------------

    /**
     * Seats one registration in the first room that has a free seat. Returns the assignment, or the
     * reason it could not be placed.
     *
     * @param  Collection<int, ExamRoom>  $rooms
     */
    private function placeOne(ExamRegistration $registration, int $dayId, int $slotId, Collection $rooms, bool $late, ?int $userId): ExamAssignment|string
    {
        $busy = ExamAssignment::where('exam_candidate_id', $registration->exam_candidate_id)
            ->where('exam_day_id', $dayId)->where('exam_time_slot_id', $slotId)
            ->with('registration.subject')->first();
        if ($busy) {
            return "Already sits {$busy->registration->subject->name_en} at this time.";
        }

        foreach ($rooms as $room) {
            $seat = $this->freeSeat($room, $dayId, $slotId);
            if ($seat === null) {
                continue;
            }
            $section = ExamSection::firstOrCreate([
                'exam_period_id' => $registration->exam_period_id,
                'exam_day_id' => $dayId,
                'exam_time_slot_id' => $slotId,
                'exam_room_id' => $room->id,
                'exam_subject_id' => $registration->exam_subject_id,
                'lecturer_id' => $registration->lecturer_id,
            ]);

            return ExamAssignment::create([
                'exam_period_id' => $registration->exam_period_id,
                'exam_registration_id' => $registration->id,
                'exam_section_id' => $section->id,
                'exam_candidate_id' => $registration->exam_candidate_id,
                'exam_day_id' => $dayId,
                'exam_time_slot_id' => $slotId,
                'exam_room_id' => $room->id,
                'seat_no' => $seat,
                'added_after_lock' => $late,
                'created_by' => $userId,
            ]);
        }

        return 'No free seat in the chosen rooms at this time.';
    }

    /** Lowest seat number not yet taken in the room at that day and time slot, or null when full. */
    private function freeSeat(ExamRoom $room, int $dayId, int $slotId, array $reserved = []): ?int
    {
        $taken = ExamAssignment::where('exam_room_id', $room->id)->where('exam_day_id', $dayId)
            ->where('exam_time_slot_id', $slotId)->pluck('seat_no')->all();
        $taken = array_flip(array_merge($taken, $reserved));
        for ($seat = 1; $seat <= $room->capacity; $seat++) {
            if (! isset($taken[$seat])) {
                return $seat;
            }
        }

        return null;
    }

    /** Rooms to fill: the ones asked for, else rooms already holding this subject at that time, then every active room. */
    private function roomOrder(ExamPeriod $period, int $dayId, int $slotId, int $subjectId, ?int $lecturerId, array $roomIds): Collection
    {
        if ($roomIds) {
            // Rooms of another campus are ignored even if their IDs are sent.
            $rooms = ExamRoom::forPeriod($period)->whereIn('id', $roomIds)->get()->keyBy('id');

            return collect($roomIds)->map(fn ($id) => $rooms[$id] ?? null)->filter()->values();
        }

        $already = ExamSection::where('exam_period_id', $period->id)->where('exam_day_id', $dayId)
            ->where('exam_time_slot_id', $slotId)->where('exam_subject_id', $subjectId)
            ->get(['exam_room_id', 'lecturer_id'])
            ->sortBy(fn ($s) => $s->lecturer_id === $lecturerId ? 0 : 1)
            ->pluck('exam_room_id')->unique()->values()->all();

        return ExamRoom::forPeriod($period)->active()->ordered()->get()
            ->sortBy(fn (ExamRoom $r) => [in_array($r->id, $already, true) ? 0 : 1, array_search($r->id, $already, true) ?: 0])
            ->values();
    }

    /**
     * After the lock: the subject's existing exam times (same lecturer first), the first one the
     * student is free at, and a room there with a free seat.
     *
     * @return array{day: ExamDay, slot: ExamTimeSlot, room: ExamRoom, seat: int}|string
     */
    private function findLatePlace(ExamPeriod $period, ExamRegistration $r, array $reserved = []): array|string
    {
        $sections = ExamSection::where('exam_period_id', $period->id)->where('exam_subject_id', $r->exam_subject_id)
            ->with(['day', 'timeSlot'])->get()
            ->sortBy(fn ($s) => [$s->lecturer_id === $r->lecturer_id ? 0 : 1, $s->day->exam_date->toDateString(), $s->timeSlot->start_time])
            ->values();
        if ($sections->isEmpty()) {
            return "{$r->subject->name_en} has no exam time yet. Unlock the schedule to place it on the board.";
        }

        $times = $sections->unique(fn ($s) => "{$s->exam_day_id}|{$s->exam_time_slot_id}");
        $busyEverywhere = true;
        foreach ($times as $time) {
            $key = "{$time->exam_day_id}|{$time->exam_time_slot_id}";
            $busy = in_array($key, $reserved['candidate'][$r->exam_candidate_id] ?? [], true)
                || ExamAssignment::where('exam_candidate_id', $r->exam_candidate_id)
                    ->where('exam_day_id', $time->exam_day_id)->where('exam_time_slot_id', $time->exam_time_slot_id)->exists();
            if ($busy) {
                continue;
            }
            $busyEverywhere = false;

            // Rooms of this subject + lecturer first, then this subject, then any active room.
            $preferred = $sections->filter(fn ($s) => "{$s->exam_day_id}|{$s->exam_time_slot_id}" === $key)
                ->sortBy(fn ($s) => $s->lecturer_id === $r->lecturer_id ? 0 : 1)->pluck('exam_room_id')->all();
            $rooms = ExamRoom::whereIn('id', $preferred)->get()->sortBy(fn ($room) => array_search($room->id, $preferred, true))
                ->concat(ExamRoom::forPeriod($period)->active()->ordered()->whereNotIn('id', $preferred)->get());

            foreach ($rooms as $room) {
                $seat = $this->freeSeat($room, $time->exam_day_id, $time->exam_time_slot_id, $reserved["{$room->id}|{$key}"] ?? []);
                if ($seat !== null) {
                    return ['day' => $time->day, 'slot' => $time->timeSlot, 'room' => $room, 'seat' => $seat];
                }
            }
        }

        if ($busyEverywhere) {
            return "The student already has another exam at every time {$r->subject->name_en} is held.";
        }
        $when = $times->map(fn ($t) => $t->day->exam_date->format('D j M').' '.$t->timeSlot->label())->implode(', ');

        return "Every room is full at {$when}. Raise a room's seat limit or add a room, then try again.";
    }

    /** @return array<int, array<int, string>> day id => slot id => "Sat 3 Oct 08:00 - 09:30" */
    private function slotLabels(ExamPeriod $period): array
    {
        $labels = [];
        foreach ($period->days()->get() as $day) {
            foreach ($period->timeSlots()->get() as $slot) {
                $labels[$day->id][$slot->id] = $day->exam_date->format('D j M').' '.$slot->label();
            }
        }

        return $labels;
    }

    private function skip(ExamRegistration $r, string $reason): array
    {
        return ['registration_id' => $r->id, 'student_code' => $r->candidate->student_code, 'full_name' => $r->candidate->full_name, 'reason' => $reason];
    }

    private function ensureDraft(ExamPeriod $period): void
    {
        if ($period->isLocked()) {
            throw new HttpException(422, 'The schedule is locked. Unlock it to change the board, or use Add after lock.');
        }
    }

    /** Runs in a transaction; a unique-key clash (someone else saved the same seat) becomes a clear message. */
    private function transaction(callable $work): array
    {
        try {
            return DB::transaction($work);
        } catch (QueryException $e) {
            if (str_contains(strtolower($e->getMessage()), 'unique')) {
                throw new HttpException(409, 'The schedule changed while you were saving (a seat or time was just taken). Reload and try again.');
            }
            throw $e;
        }
    }
}
