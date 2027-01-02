<?php

namespace App\Services\Reports;

use App\Models\ActivityLog;
use App\Models\Attendance\AttendanceClass;
use App\Models\Batch;
use App\Models\CampusTransfer;
use App\Models\Campus;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\StudentTermRecord;
use Carbon\CarbonImmutable;
use Illuminate\Support\Collection;

/**
 * The day-by-day record of one month: new paid registrations, who came in (re-enrolled, transferred,
 * campus move in) and who went out (drop out, campus move out, deferred).
 *
 * The day an event belongs to:
 *  - New: the student's Date Register. Unpaid students and those counted as coming in are not in it.
 *  - a semester added with a status (by hand, import or Move students): its registration date;
 *  - a status changed later: the day the change was saved, from the change log (the last one of that day,
 *    so a mistake corrected the same day is not counted);
 *  - campus moves: the dates on the Campus Transfer record, at the campus left and the campus joined.
 * Only Bachelor and Associate, as on the other reports. Deleted students are not counted.
 */
class DailyStatistics
{
    private const CHUNK = 1000;

    /**
     * @param  string|null  $month  "2027-01"; null = this month
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private ?string $month = null, private ?int $batchId = null, private ?int $campusId = null, private ?array $campusIds = null) {}

    public static function metrics(): array
    {
        return ['new', ...array_keys(config('students.daily_statistics.in')), ...array_keys(config('students.daily_statistics.out'))];
    }

    public function toArray(): array
    {
        $today = AttendanceClass::localToday();
        $first = $this->month ? CarbonImmutable::createFromFormat('!Y-m', $this->month, $today->timezone) : $today->startOfMonth();
        // No rows for days that have not come yet.
        $last = $first->endOfMonth()->min($today->endOfDay());

        $campuses = Campus::query()->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->orderBy('sort_order')->orderBy('id')->get();
        $events = $first->greaterThan($today) ? collect() : $this->mine($this->events($first, $last));

        $days = [];
        for ($day = $first; $day->lessThanOrEqualTo($last); $day = $day->addDay()) {
            $date = $day->format('Y-m-d');
            $days[] = ['date' => $date, ...$this->count($events->where('date', $date))];
        }

        // Only campuses with something to show, or the chosen one.
        $shown = $campuses->filter(fn (Campus $c) => $this->campusId !== null ? $c->id === $this->campusId : $events->contains('campus_id', $c->id))->values();
        $date = $today->format('Y-m-d');

        $figures = fn (Campus $c) => [
            'id' => $c->id, 'label' => $c->name_en, 'code' => $c->code,
            'today' => $this->count($events->where('campus_id', $c->id)->where('date', $date)),
            'month' => $this->count($events->where('campus_id', $c->id)),
        ];
        // The big cards show every campus that is in use, also on a quiet day; an old empty one stays out.
        $used = Student::query()->distinct()->pluck('campus_id')->flip();
        $cards = $campuses->filter(fn (Campus $c) => $this->campusId !== null ? $c->id === $this->campusId : $used->has($c->id) || $events->contains('campus_id', $c->id))->values();

        return [
            'month' => $first->format('Y-m'),
            'today' => $date,
            'batch_id' => $this->batchId,
            'campus_id' => $this->campusId,
            'batches' => Batch::query()->get()->sortByDesc(fn (Batch $b) => (int) preg_replace('/\D/', '', (string) ($b->code ?: $b->name_en)))
                ->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?: $b->name_en])->values()->all(),
            'campus_options' => $campuses->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all(),
            'in' => config('students.daily_statistics.in'),
            'out' => config('students.daily_statistics.out'),
            'days' => $days,
            'total' => $this->count($events),
            'campuses' => $shown->map($figures)->all(),
            'campus_cards' => $cards->map($figures)->all(),
        ];
    }

    /**
     * The short report of one day: who was new, came in or left, and the same counted by batch, faculty and
     * major, beside the month up to that day and who is studying now.
     */
    public function day(?string $date = null): array
    {
        $today = AttendanceClass::localToday();
        $day = $date ? CarbonImmutable::createFromFormat('!Y-m-d', $date, $today->timezone)->min($today) : $today;
        $date = $day->format('Y-m-d');

        $events = $this->mine($this->events($day->startOfMonth(), $day->endOfDay()));
        $people = collect();
        foreach ($events->pluck('student_id')->unique()->chunk(self::CHUNK) as $ids) {
            $people = $people->union(Student::query()->whereIn('id', $ids)
                ->get(['id', 'student_code', 'name_en', 'name_kh', 'batch_id', 'major_id', 'shift_id', 'current_year_level'])->keyBy('id'));
        }

        $batches = Batch::query()->get()->mapWithKeys(fn (Batch $b) => [$b->id => $b->code ?: $b->name_en]);
        $majors = Major::query()->with('faculty')->get()->keyBy('id');
        $shifts = Shift::query()->pluck('name_en', 'id');
        $campuses = Campus::query()->pluck('name_en', 'id');
        $labels = ['new' => 'New', ...config('students.daily_statistics.in'), ...config('students.daily_statistics.out')];
        $batchOf = fn (?int $id) => $batches[$id] ?? 'No batch';
        $majorOf = fn (?int $id) => $majors->get($id)?->name_en ?? 'No major';
        $facultyOf = fn (?int $id) => $majors->get($id)?->faculty?->name_en ?? 'No faculty';

        $events = $events->map(function (array $e) use ($people) {
            $s = $people[$e['student_id']];

            return [...$e, 'batch_id' => $s->batch_id, 'major_id' => $s->major_id, 'shift_id' => $s->shift_id, 'year' => $e['year'] ?? $s->current_year_level];
        });
        $studying = $this->studying();

        $group = function (callable $name) use ($events, $studying, $date) {
            $moved = $events->groupBy(fn ($e) => $name($e['batch_id'], $e['major_id']));
            $now = $studying->groupBy(fn ($r) => $name($r->batch_id, $r->major_id))->map(fn ($rows) => (int) $rows->sum('n'));

            return $moved->keys()->merge($now->keys())->unique()
                ->sort(fn ($a, $b) => strnatcmp((string) $a, (string) $b))->values()
                ->map(fn ($label) => [
                    'label' => (string) $label,
                    'today' => $this->short($moved->get($label, collect())->where('date', $date)),
                    'month' => $this->short($moved->get($label, collect())),
                    'studying' => $now->get($label, 0),
                ]);
        };

        return [
            'date' => $date,
            'today' => $today->format('Y-m-d'),
            'total' => [
                'today' => $this->short($events->where('date', $date)),
                'month' => $this->short($events),
                'studying' => (int) $studying->sum('n'),
            ],
            // Newest batch first.
            'by_batch' => $group(fn ($batch) => $batchOf($batch))->reverse()->values()->all(),
            'by_faculty' => $group(fn ($batch, $major) => $facultyOf($major))->all(),
            'by_major' => $group(fn ($batch, $major) => $majorOf($major))->all(),
            'students' => $events->where('date', $date)->map(fn (array $e) => [
                'code' => $people[$e['student_id']]->student_code,
                'name' => $people[$e['student_id']]->name_en ?: $people[$e['student_id']]->name_kh,
                'kind' => $this->kind($e['metric']),
                'type' => $labels[$e['metric']],
                'batch' => $batchOf($e['batch_id']),
                'year' => $e['year'],
                'shift' => $shifts[$e['shift_id']] ?? '—',
                'faculty' => $facultyOf($e['major_id']),
                'major' => $majorOf($e['major_id']),
                'campus' => $campuses[$e['campus_id']] ?? '—',
            ])->sortBy([['kind', 'desc'], ['batch', 'desc'], ['year', 'asc'], ['shift', 'asc'], ['code', 'asc']])->values()->all(),
        ];
    }

    private function kind(string $metric): string
    {
        return match (true) {
            $metric === 'new' => 'new',
            array_key_exists($metric, config('students.daily_statistics.in')) => 'in',
            default => 'out',
        };
    }

    /** @return array{new: int, in: int, out: int} */
    private function short(Collection $events): array
    {
        $counts = $events->countBy(fn ($e) => $this->kind($e['metric']));

        return ['new' => $counts->get('new', 0), 'in' => $counts->get('in', 0), 'out' => $counts->get('out', 0)];
    }

    /** Students whose current semester has an active status (Unpaid included), by batch and major. */
    private function studying(): Collection
    {
        $degrees = MonthlyReport::degreeIds();

        return Student::query()
            ->join('student_term_records as t', fn ($join) => $join->on('t.student_id', '=', 'students.id')
                ->on('t.year_level', '=', 'students.current_year_level')
                ->on('t.semester', '=', 'students.current_semester'))
            ->whereIn('t.status', (array) config('students.monthly_report.active'))
            ->when($this->batchId !== null, fn ($q) => $q->where('students.batch_id', $this->batchId))
            ->when($this->campusId !== null, fn ($q) => $q->where('students.campus_id', $this->campusId))
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('students.campus_id', $this->campusIds))
            ->when($degrees !== [], fn ($q) => $q->whereIn('students.degree_type_id', $degrees))
            ->selectRaw('students.batch_id, students.major_id, count(distinct students.id) as n')
            ->groupBy('students.batch_id', 'students.major_id')
            ->toBase()->get();
    }

    /** The events at the chosen campus, and never outside the user's campuses. */
    private function mine(Collection $events): Collection
    {
        return $events->filter(fn ($e) => ($this->campusId === null || $e['campus_id'] === $this->campusId)
            && ($this->campusIds === null || in_array($e['campus_id'], $this->campusIds, true)));
    }

    /** Every metric, and the In and Out totals. */
    private function count(Collection $events): array
    {
        $counts = $events->countBy('metric');
        $values = array_combine(self::metrics(), array_map(fn ($m) => $counts->get($m, 0), self::metrics()));
        $sum = fn (string $group) => array_sum(array_intersect_key($values, config("students.daily_statistics.{$group}")));

        return [...$values, 'total_in' => $sum('in'), 'total_out' => $sum('out')];
    }

    /** @return Collection<int, array{date: string, metric: string, campus_id: int, student_id: int, year: int|null}> events of the month */
    private function events(CarbonImmutable $first, CarbonImmutable $last): Collection
    {
        $from = $first->format('Y-m-d');
        $to = $last->format('Y-m-d');
        $tracked = array_diff(self::metrics(), ['new']);

        // ---- Status changes saved this month ("logged": term record id => day => status) ----
        $changed = [];
        $logs = ActivityLog::query()->where('record_type', 'StudentTermRecord')->whereIn('event', ['created', 'updated'])
            // The log is in UTC, the days are Phnom Penh days.
            ->whereBetween('created_at', [$first->utc()->toDateTimeString(), $last->utc()->toDateTimeString()])
            ->orderBy('id')->get(['id', 'record_id', 'event', 'properties', 'created_at']);
        foreach ($logs as $log) {
            $status = $log->properties['new']['status'] ?? null;
            // A new semester is dated by its registration (below), not by the day it was typed.
            if ($status !== null && $log->event === 'updated') {
                $day = CarbonImmutable::parse($log->getRawOriginal('created_at'), 'UTC')->setTimezone($first->timezone)->format('Y-m-d');
                $changed[$log->record_id][$day] = $status;
            }
        }

        // ---- Semesters that started with one of these statuses, registered this month ----
        $started = StudentTermRecord::query()
            ->whereDate('registered_at', '>=', $from)->whereDate('registered_at', '<=', $to)
            ->get(['id', 'student_id', 'year_level', 'status', 'registered_at']);
        // A record whose status was changed afterwards started with the old value.
        $firstChange = collect();
        foreach ($started->pluck('id')->chunk(self::CHUNK) as $ids) {
            $firstChange = $firstChange->union(ActivityLog::query()->where('record_type', 'StudentTermRecord')->where('event', 'updated')
                ->whereIn('record_id', $ids)->orderBy('id')->get(['record_id', 'properties'])
                ->filter(fn ($log) => isset($log->properties['old']['status']))
                ->unique('record_id')->mapWithKeys(fn ($log) => [$log->record_id => $log->properties['old']['status']]));
        }

        $events = [];
        foreach ($started as $record) {
            $events[] = ['student_id' => $record->student_id, 'year' => $record->year_level, 'date' => $record->registered_at->format('Y-m-d'), 'metric' => $firstChange->get($record->id, $record->status)];
        }
        $owners = collect();
        foreach (collect(array_keys($changed))->chunk(self::CHUNK) as $ids) {
            $owners = $owners->union(StudentTermRecord::query()->whereIn('id', $ids)->get(['id', 'student_id', 'year_level'])->keyBy('id'));
        }
        foreach ($changed as $recordId => $days) {
            foreach ($days as $day => $status) {
                if ($owners->has($recordId)) {
                    $events[] = ['student_id' => $owners[$recordId]->student_id, 'year' => $owners[$recordId]->year_level, 'date' => $day, 'metric' => $status];
                }
            }
        }
        $events = collect($events)->filter(fn ($e) => in_array($e['metric'], $tracked, true));

        // ---- New registrations ----
        $new = Student::query()->whereDate('registered_at', '>=', $from)->whereDate('registered_at', '<=', $to)
            ->with('termRecords:id,student_id,year_level,semester,status')->get(['id', 'registered_at']);
        $notNew = [...array_keys(config('students.daily_statistics.in')), ...config('students.monthly_report.unpaid')];
        foreach ($new as $student) {
            $status = $student->termRecords->sortBy(fn ($t) => $t->year_level * 10 + $t->semester)->first()?->status;
            if (! in_array($status, $notNew, true)) {
                $events->push(['student_id' => $student->id, 'year' => $student->termRecords->min('year_level'), 'date' => $student->registered_at->format('Y-m-d'), 'metric' => 'new']);
            }
        }

        // ---- The students behind the events: this batch, these degrees, and their campus ----
        $degrees = MonthlyReport::degreeIds();
        $transfers = CampusTransfer::query()->get(['student_id', 'from_campus_id', 'to_campus_id', 'moved_on', 'registered_on']);
        $ids = $events->pluck('student_id')->merge($transfers->pluck('student_id'))->unique()->values();
        $students = collect();
        foreach ($ids->chunk(self::CHUNK) as $chunk) {
            $students = $students->union(Student::query()->whereIn('id', $chunk)
                ->when($this->batchId !== null, fn ($q) => $q->where('batch_id', $this->batchId))
                ->when($degrees !== [], fn ($q) => $q->whereIn('degree_type_id', $degrees))
                ->pluck('campus_id', 'id'));
        }

        // Campus moves come from their own record: the student's campus is only where they are today.
        $moved = $transfers->pluck('student_id')->flip();
        $events = $events
            ->reject(fn ($e) => in_array($e['metric'], ['campus_move_in', 'campus_move_out'], true) && $moved->has($e['student_id']))
            ->filter(fn ($e) => $students->has($e['student_id']))
            ->map(fn ($e) => [...$e, 'campus_id' => (int) $students[$e['student_id']]]);
        foreach ($transfers as $transfer) {
            if (! $students->has($transfer->student_id)) {
                continue;
            }
            foreach ([['campus_move_out', $transfer->moved_on, $transfer->from_campus_id], ['campus_move_in', $transfer->registered_on, $transfer->to_campus_id]] as [$metric, $date, $campus]) {
                if ($date && $date->format('Y-m-d') >= $from && $date->format('Y-m-d') <= $to) {
                    $events->push(['date' => $date->format('Y-m-d'), 'metric' => $metric, 'campus_id' => (int) $campus, 'student_id' => $transfer->student_id, 'year' => null]);
                }
            }
        }

        return $events->values();
    }
}
