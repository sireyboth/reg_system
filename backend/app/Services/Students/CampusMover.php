<?php

namespace App\Services\Students;

use App\Models\Attendance\AttendanceClass;
use App\Models\CampusTransfer;
use App\Models\Scopes\CampusScope;
use App\Models\Student;
use App\Models\StudentTermRecord;
use App\Models\User;
use App\Services\Attendance\ClassRoster;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Campus transfer: a student leaves one campus of the school for another.
 *
 * Rules (registrar, 2026-12-30):
 * - Two steps: the old campus moves the student out (moveOut) and the new campus registers them when they come
 *   (register). Between the two the student is waiting: Campus Move Out at the old campus, active nowhere and
 *   on no class list. A student who is already registered there is moved in one step (move).
 * - They may register at another campus than they first said, and in a later semester. The semester they left
 *   then stays Campus Move Out.
 * - One registration, one record: once registered the student belongs to the new campus, with the semester
 *   status Campus Move In (or still Unpaid, so an unpaid student does not become paid by moving).
 * - The old campus keeps counting the student as Campus Move Out. That is worked out from the transfer
 *   (MovedOutStudents); no second record is made, so ID + Major + Batch stays unique.
 * - Attendance of the old campus is kept: the student leaves those class lists on the move date and joins
 *   the chosen classes of the new campus. Absences of the same subject count together (OldCampusAttendance).
 */
class CampusMover
{
    /** Semester statuses a moved student may have at the new campus. */
    public const STATUSES = ['campus_move_in', 'unpaid'];

    /** Semester status while waiting: not one of the active statuses, so the student counts as left. */
    public const WAITING_STATUS = 'campus_move_out';

    public function __construct(private ClassRoster $roster) {}

    /**
     * Step 1: the student leaves the old campus and is not registered anywhere yet.
     *
     * @param  array{to_campus_id: int, moved_on: string, reason: string}  $data  to_campus_id = where they say they go
     */
    public function moveOut(Student $student, array $data, User $user): CampusTransfer
    {
        return DB::transaction(function () use ($student, $data, $user) {
            [$student, $term] = $this->leaving($student, (int) $data['to_campus_id']);

            $transfer = CampusTransfer::create([
                ...$this->leavingColumns($student, $term, $data, $user),
                'planned_campus_id' => $data['to_campus_id'], 'to_status' => self::WAITING_STATUS,
            ]);
            $term->setRelation('student', $student)->update(['status' => self::WAITING_STATUS]);
            $this->leaveClasses($transfer);

            return $transfer;
        });
    }

    /**
     * Step 2: the waiting student came to the new campus.
     *
     * @param  array{to_campus_id: int, to_shift_id: int, to_class_group_id?: int|null, to_status: string, registered_on: string, year_level: int, semester: int, class_ids?: list<int>}  $data
     */
    public function register(CampusTransfer $transfer, array $data, User $user): CampusTransfer
    {
        return DB::transaction(function () use ($transfer, $data, $user) {
            $student = $this->lockedStudent($transfer);
            if ($problem = $this->registerProblem($transfer, $student)) {
                throw ValidationException::withMessages(['transfer' => [$problem]]);
            }
            if ((int) $data['to_campus_id'] === (int) $transfer->from_campus_id) {
                throw ValidationException::withMessages(['to_campus_id' => ['This is the campus the student left. If they stay there, cancel the move out.']]);
            }
            [$year, $semester] = [(int) $data['year_level'], (int) $data['semester']];
            if (! in_array(['year_level' => $year, 'semester' => $semester], self::semestersFrom($transfer), true)) {
                throw ValidationException::withMessages(['semester' => ['Choose the semester the student left, or a later one.']]);
            }

            $classIds = $this->joinable($student, (int) $data['to_campus_id'], $year, $semester, $data['class_ids'] ?? []);
            $transfer->update([
                'to_campus_id' => $data['to_campus_id'], 'to_shift_id' => $data['to_shift_id'], 'to_class_group_id' => $data['to_class_group_id'] ?? null,
                'to_status' => $data['to_status'], 'registered_on' => $data['registered_on'], 'registered_by' => $user->id,
                'registered_year_level' => $year, 'registered_semester' => $semester, 'joined_class_ids' => $classIds,
            ]);

            $term = $year === $transfer->year_level && $semester === $transfer->semester
                ? self::currentTerm($student)
                : $student->termRecords()->make(['year_level' => $year, 'semester' => $semester, 'registered_at' => $data['registered_on'], 'created_by' => $user->id]);
            $this->place($student, $term, $data['to_campus_id'], $data['to_shift_id'], $data['to_class_group_id'] ?? null, $data['to_status'], $user);
            $this->joinClasses($student, $classIds);

            return $transfer;
        });
    }

    /**
     * Both steps at once, for a student who is already registered at the new campus.
     *
     * @param  array{to_campus_id: int, to_shift_id: int, to_class_group_id?: int|null, to_status: string, moved_on: string, reason: string, class_ids?: list<int>}  $data
     */
    public function move(Student $student, array $data, User $user): CampusTransfer
    {
        return DB::transaction(function () use ($student, $data, $user) {
            [$student, $term] = $this->leaving($student, (int) $data['to_campus_id']);
            $classIds = $this->joinable($student, (int) $data['to_campus_id'], $term->year_level, $term->semester, $data['class_ids'] ?? []);

            $transfer = CampusTransfer::create([
                ...$this->leavingColumns($student, $term, $data, $user),
                'to_shift_id' => $data['to_shift_id'], 'to_class_group_id' => $data['to_class_group_id'] ?? null, 'to_status' => $data['to_status'],
                'registered_on' => $data['moved_on'], 'registered_by' => $user->id,
                'registered_year_level' => $term->year_level, 'registered_semester' => $term->semester, 'joined_class_ids' => $classIds,
            ]);

            $this->place($student, $term, $data['to_campus_id'], $data['to_shift_id'], $data['to_class_group_id'] ?? null, $data['to_status'], $user);
            $this->leaveClasses($transfer);
            $this->joinClasses($student, $classIds);

            return $transfer;
        });
    }

    /**
     * The waiting student stays at the old campus after all: status and class lists as they were. When staff
     * already changed the student on the profile, that newer work is kept and only the waiting ends.
     */
    public function cancel(CampusTransfer $transfer, User $user): void
    {
        DB::transaction(function () use ($transfer) {
            $student = $this->lockedStudent($transfer);
            if (! $transfer->isWaiting()) {
                throw ValidationException::withMessages(['transfer' => ['The student is already registered at the new campus. Undo the registration first.']]);
            }
            $term = $student ? self::currentTerm($student) : null;
            $untouched = $student && $this->isAt($student, $term, $transfer->from_campus_id, $transfer->year_level, $transfer->semester);
            if ($untouched && $term->status === self::WAITING_STATUS) {
                $term->setRelation('student', $student)->update(['status' => $transfer->from_status]);
            }
            if ($untouched && ($term->status === $transfer->from_status || self::isStudying($term))) {
                $this->rejoinOldClasses($transfer);
            }

            $transfer->delete(); // the student's Change log keeps what it was
        });
    }

    /** Takes back step 2 only: the student is waiting again, as after the move out. */
    public function undoRegistration(CampusTransfer $transfer, User $user): CampusTransfer
    {
        return DB::transaction(function () use ($transfer, $user) {
            $student = $this->lockedStudent($transfer);
            if ($transfer->isWaiting() || $transfer->planned_campus_id === null) {
                throw ValidationException::withMessages(['transfer' => ['This transfer has no registration to undo.']]);
            }
            $term = $this->undoable($transfer, $student);

            $this->leaveJoinedClasses($transfer);
            $student->update(['campus_id' => $transfer->from_campus_id, 'shift_id' => $transfer->from_shift_id, 'class_group_id' => $transfer->from_class_group_id, 'updated_by' => $user->id]);
            $term->setRelation('student', $student);
            // A later semester exists only because of this registration; the one they left is still Move Out.
            $term->year_level === $transfer->year_level && $term->semester === $transfer->semester
                ? $term->update(['status' => self::WAITING_STATUS, 'class_group_id' => $transfer->from_class_group_id])
                : $term->delete();

            $transfer->update([
                'to_campus_id' => $transfer->planned_campus_id, 'to_shift_id' => null, 'to_class_group_id' => null, 'to_status' => self::WAITING_STATUS,
                'registered_on' => null, 'registered_by' => null, 'registered_year_level' => null, 'registered_semester' => null, 'joined_class_ids' => null,
            ]);

            return $transfer;
        });
    }

    /** Takes back a one-step transfer made by mistake: campus, shift, group, status and class lists as they were. */
    public function undo(CampusTransfer $transfer, User $user): void
    {
        DB::transaction(function () use ($transfer, $user) {
            $student = $this->lockedStudent($transfer);
            if ($transfer->planned_campus_id !== null) {
                throw ValidationException::withMessages(['transfer' => ['Undo the registration first, then cancel the move out.']]);
            }
            $term = $this->undoable($transfer, $student);

            $this->place($student, $term, $transfer->from_campus_id, $transfer->from_shift_id, $transfer->from_class_group_id, $transfer->from_status, $user);
            $this->leaveJoinedClasses($transfer);
            $this->rejoinOldClasses($transfer);

            $transfer->delete(); // the student's Change log keeps what it was
        });
    }

    /** Why this student cannot leave their campus, or null. */
    public function problem(Student $student): ?string
    {
        $term = self::currentTerm($student);

        return match (true) {
            ! $term => 'This student has no semester yet. Add the semester on the profile first.',
            CampusTransfer::query()->waiting()->where('student_id', $student->id)->exists() => 'This student already moved out and is waiting to register. Open them in the Waiting list to register them or to cancel.',
            // Campus Move Out set by hand on the profile: the transfer was never recorded, so it still can be.
            ! self::isStudying($term) && $term->status !== self::WAITING_STATUS => 'This student is not studying now, so they cannot change campus. Check the semester status on the profile first.',
            default => null,
        };
    }

    /** Why this waiting student cannot be registered, or null. */
    public function registerProblem(CampusTransfer $transfer, ?Student $student): ?string
    {
        $term = $student ? self::currentTerm($student) : null;

        return match (true) {
            ! $student => 'This student was deleted.',
            ! $transfer->isWaiting() => 'This student is already registered at the new campus.',
            ! $this->isAt($student, $term, $transfer->from_campus_id, $transfer->year_level, $transfer->semester) || $term->status !== self::WAITING_STATUS => 'The campus, semester or status of this student was changed on the profile after they moved out. Cancel this move out, then make a new transfer.',
            default => null,
        };
    }

    /**
     * Semesters a waiting student can continue in: the one they left and every later one.
     *
     * @return list<array{year_level: int, semester: int}>
     */
    public static function semestersFrom(CampusTransfer $transfer): array
    {
        $all = [];
        foreach (range($transfer->year_level, max($transfer->year_level, (int) config('students.max_year_level'))) as $year) {
            foreach (range(1, (int) config('students.semesters_per_year')) as $semester) {
                if ($year > $transfer->year_level || $semester >= $transfer->semester) {
                    $all[] = ['year_level' => $year, 'semester' => $semester];
                }
            }
        }

        return $all;
    }

    /** The newest record of the student's current year and semester, as the reports read it. */
    public static function currentTerm(Student $student): ?StudentTermRecord
    {
        return $student->termRecords()->reorder()->where('year_level', $student->current_year_level)
            ->where('semester', $student->current_semester)->orderByDesc('id')->first();
    }

    /** Classes of a campus the student could join: their batch and the given semester, not over yet. */
    public function classesFor(Student $student, int $campusId, int $year, int $semester): Builder
    {
        return $this->running()->where('campus_id', $campusId)->whereNull('disabled_at')
            ->where('batch_id', $student->batch_id)->where('year_level', $year)->where('semester', $semester);
    }

    /** Classes whose term, make-up weeks included, is not over. */
    public function running(): Builder
    {
        $today = AttendanceClass::localToday()->format('Y-m-d');

        return AttendanceClass::query()->where(fn ($q) => $q->whereDate('ends_on', '>=', $today)->orWhereDate('makeup_ends_on', '>=', $today));
    }

    /** The student of a transfer. Without the campus limit: who may work on the transfer is checked by the controller. */
    public static function studentOf(CampusTransfer $transfer): ?Student
    {
        return Student::query()->withoutGlobalScope(CampusScope::class)->find($transfer->student_id);
    }

    /**
     * The student, locked, with their semester. Locked: two people pressing the button together must not
     * make two transfers.
     *
     * @return array{0: Student, 1: StudentTermRecord}
     */
    private function leaving(Student $student, int $toCampusId): array
    {
        $student = Student::query()->lockForUpdate()->findOrFail($student->id);
        if ($problem = $this->problem($student)) {
            throw ValidationException::withMessages(['student_id' => [$problem]]);
        }
        if ((int) $student->campus_id === $toCampusId) {
            throw ValidationException::withMessages(['to_campus_id' => ['The student is already at this campus.']]);
        }

        return [$student, self::currentTerm($student)];
    }

    /** What both ways of leaving write on the transfer. */
    private function leavingColumns(Student $student, StudentTermRecord $term, array $data, User $user): array
    {
        return [
            'student_id' => $student->id, 'from_campus_id' => $student->campus_id, 'to_campus_id' => $data['to_campus_id'],
            'from_shift_id' => $student->shift_id, 'from_class_group_id' => $student->class_group_id,
            'year_level' => $term->year_level, 'semester' => $term->semester, 'from_status' => $term->status,
            'moved_on' => $data['moved_on'], 'reason' => $data['reason'], 'created_by' => $user->id,
        ];
    }

    /** Locks the student, then reads the transfer again: someone else may have just changed it. */
    private function lockedStudent(CampusTransfer $transfer): ?Student
    {
        $student = Student::query()->withoutGlobalScope(CampusScope::class)->lockForUpdate()->find($transfer->student_id);
        $transfer->refresh();

        return $student;
    }

    /** The semester the transfer put the student in, or an error when something newer was built on it. */
    private function undoable(CampusTransfer $transfer, ?Student $student): StudentTermRecord
    {
        $term = $student ? self::currentTerm($student) : null;
        $problem = match (true) {
            ! $student => 'This student was deleted.',
            (int) CampusTransfer::query()->where('student_id', $transfer->student_id)->max('id') !== $transfer->id => 'Only the latest transfer of a student can be undone.',
            (int) $student->campus_id !== (int) $transfer->to_campus_id => 'The campus of this student was changed after the transfer.',
            ! $this->isAt($student, $term, $transfer->to_campus_id, $transfer->registered_year_level, $transfer->registered_semester) => 'The student has already moved to another semester.',
            default => null,
        };
        if ($problem) {
            throw ValidationException::withMessages(['transfer' => [$problem]]);
        }

        return $term;
    }

    private function isAt(Student $student, ?StudentTermRecord $term, int $campusId, int $year, int $semester): bool
    {
        return $term && (int) $student->campus_id === $campusId && $term->year_level === $year && $term->semester === $semester;
    }

    private static function isStudying(StudentTermRecord $term): bool
    {
        return in_array($term->status, (array) config('students.monthly_report.active'), true);
    }

    /**
     * The chosen classes the student can really join. A class they are already in there is not this transfer's
     * work, so undoing it must not touch it.
     *
     * @return list<int>
     */
    private function joinable(Student $student, int $campusId, int $year, int $semester, array $classIds): array
    {
        return $this->classesFor($student, $campusId, $year, $semester)->whereIn('id', $classIds)
            ->whereDoesntHave('students', fn ($q) => $q->withoutGlobalScope(CampusScope::class)->whereKey($student->id))->pluck('id')->all();
    }

    private function joinClasses(Student $student, array $classIds): void
    {
        foreach (AttendanceClass::query()->whereIn('id', $classIds)->get() as $class) {
            $this->roster->addByHand($class, collect([$student]));
        }
    }

    private function leaveClasses(CampusTransfer $transfer): void
    {
        DB::table('attendance_class_students')->where('student_id', $transfer->student_id)->whereNull('left_on')
            ->whereIn('attendance_class_id', $this->running()->where('campus_id', $transfer->from_campus_id)->select('id'))
            ->update(['left_on' => $transfer->moved_on->format('Y-m-d'), 'campus_transfer_id' => $transfer->id, 'updated_at' => now()]);
    }

    private function rejoinOldClasses(CampusTransfer $transfer): void
    {
        DB::table('attendance_class_students')->where('campus_transfer_id', $transfer->id)
            ->update(['left_on' => null, 'campus_transfer_id' => null, 'updated_at' => now()]);
    }

    /** Off the new classes: a list line without marks goes, one with marks stays as "left". */
    private function leaveJoinedClasses(CampusTransfer $transfer): void
    {
        $classIds = $transfer->joined_class_ids ?? [];
        $joined = DB::table('attendance_class_students')->where('student_id', $transfer->student_id)->whereNull('left_on')
            ->whereIn('attendance_class_id', AttendanceClass::query()->where('campus_id', $transfer->to_campus_id)->whereIn('id', $classIds)->select('id'));
        $marked = DB::table('attendance_records as r')->join('attendance_sessions as s', 's.id', '=', 'r.attendance_session_id')
            ->where('r.student_id', $transfer->student_id)->whereIn('s.attendance_class_id', $classIds)->distinct()->pluck('s.attendance_class_id')->all();
        (clone $joined)->whereNotIn('attendance_class_id', $marked)->delete();
        $joined->update(['left_on' => AttendanceClass::localToday()->format('Y-m-d'), 'updated_at' => now()]);
    }

    /** The student first: saving the semester copies its group onto the student. */
    private function place(Student $student, StudentTermRecord $term, int $campusId, ?int $shiftId, ?int $groupId, string $status, User $user): void
    {
        $student->update(['campus_id' => $campusId, 'shift_id' => $shiftId ?? $student->shift_id, 'class_group_id' => $groupId, 'updated_by' => $user->id]);
        $term->setRelation('student', $student)->fill(['status' => $status, 'class_group_id' => $groupId])->save();
    }
}
