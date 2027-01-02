<?php

namespace App\Services\Reports;

use App\Models\AcademicYear;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\ClassRoom;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use Illuminate\Support\Facades\DB;

/**
 * "Students by class" for APDO and the registrar: for each campus and batch, every major (and student
 * group) with its Active and Unpaid students in each shift, read live from the main list, and the room
 * the registrar gave it. Majors with the same room in the same shift are one combined class; the page
 * adds them up (TO) and counts the rooms (CL).
 *
 * Active and Unpaid follow the Monthly Report: Active = current semester status in the configured active
 * list; Unpaid = semester status Unpaid ("PAID From ACC" is not used). Only the report's degrees (Bachelor, Associate) count.
 */
class StudentsByClass
{
    public const FILTERS = ['campus_id', 'batch_id', 'year_level', 'semester'];

    /**
     * @param  array<string, mixed>  $filters  FILTERS
     * @param  list<int>|null  $campusIds  the user's campuses (null = every campus). The student counts are
     *                                     already limited by CampusScope; this limits the campus list and rooms.
     */
    public function __construct(private array $filters, private ?array $campusIds = null) {}

    public function toArray(): array
    {
        $counts = $this->counts();

        // One block per campus and batch that has students: campuses in their order, then batches in the
        // Detail by Major order (B before G, newest first).
        $campusOrder = Campus::query()->ordered()->pluck('id')->flip();
        $batches = Batch::query()->get()->keyBy('id');
        $batchRank = $batches
            ->sortByDesc(fn (Batch $b) => [str_starts_with((string) $b->code, 'B') ? 1 : 0, strlen((string) ($b->code ?: $b->name_en)), $b->code ?: $b->name_en])
            ->keys()->flip();
        $blocks = $counts->map(fn ($r) => ['campus_id' => $r->campus_id === null ? null : (int) $r->campus_id, 'batch_id' => $r->batch_id === null ? null : (int) $r->batch_id])
            ->unique(fn ($b) => "{$b['campus_id']}|{$b['batch_id']}")
            ->sortBy(fn ($b) => [$campusOrder[$b['campus_id']] ?? 999, $batchRank[$b['batch_id']] ?? 999])
            ->values();

        $majorIds = $counts->pluck('major_id')->filter()->unique()->all();
        $majors = Major::query()->whereIn('id', $majorIds)->get();
        $facultyIds = $majors->pluck('faculty_id')->filter()->unique()->all();

        return [
            'generated_at' => now()->toIso8601String(),
            // For the printed sheet's heading and room summary.
            'academic_year' => $this->academicYear(),
            'detail_from_batch' => config('students.monthly_report.detail_from_batch'),
            'batch_years' => $this->batchYears(),
            'filters' => [
                'campuses' => $this->campuses()->ordered()->get()->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all(),
                'batches' => Batch::query()->ordered()->get()->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?: $b->name_en])->all(),
                'year_levels' => (int) config('students.max_year_level', 5),
                'semesters_per_year' => (int) config('students.semesters_per_year', 2),
            ],
            'shifts' => Shift::query()->ordered()->get()->map(fn (Shift $s) => ['id' => $s->id, 'label' => $s->name_en])->all(),
            'campuses' => $this->campuses()->get()->mapWithKeys(fn (Campus $c) => [$c->id => $c->name_en])->all(),
            'batches' => $batches->map(fn (Batch $b) => $b->code ?: $b->name_en)->all(),
            'faculties' => Faculty::query()->whereIn('id', $facultyIds)->ordered()->get()
                ->map(fn (Faculty $f) => ['id' => $f->id, 'label' => $f->name_en, 'code' => $f->code ?: MajorDetailReport::initials($f->name_en), ...EnrollmentByYear::facultyColours()[$f->id]])->values()->all(),
            'majors' => $majors->sortBy(fn (Major $m) => [$m->sort_order, $m->name_en])
                ->map(fn (Major $m) => ['id' => $m->id, 'label' => $m->name_en, 'code' => $m->code ?: MajorDetailReport::initials($m->name_en), 'faculty_id' => $m->faculty_id])->values()->all(),
            'class_groups' => ClassGroup::query()->whereIn('id', $counts->pluck('class_group_id')->filter()->unique()->all())->get()
                ->mapWithKeys(fn (ClassGroup $g) => [$g->id => $g->code ?: $g->name_en])->all(),
            'blocks' => $blocks->all(),
            // campus, batch, major, group, shift => total / active / unpaid
            'cells' => $counts->map(fn ($r) => [
                'campus_id' => $r->campus_id === null ? null : (int) $r->campus_id,
                'batch_id' => $r->batch_id === null ? null : (int) $r->batch_id,
                'major_id' => $r->major_id === null ? null : (int) $r->major_id,
                'class_group_id' => $r->class_group_id === null ? null : (int) $r->class_group_id,
                'shift_id' => $r->shift_id === null ? null : (int) $r->shift_id,
                'total' => (int) $r->total,
                'active' => (int) $r->active,
                'unpaid' => (int) $r->unpaid,
                'female_active' => (int) $r->female_active,
                'female_unpaid' => (int) $r->female_unpaid,
            ])->values()->all(),
            'rooms' => ClassRoom::query()
                ->when($this->campusIds !== null, fn ($q) => $q->whereIn('campus_id', $this->campusIds))
                ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('campus_id', $this->filters['campus_id']))
                ->when(! empty($this->filters['batch_id']), fn ($q) => $q->where('batch_id', $this->filters['batch_id']))
                ->get(['campus_id', 'batch_id', 'shift_id', 'major_id', 'class_group_id', 'room'])->all(),
        ];
    }

    /** Campuses this user may see: a campus-limited user never gets the names of the other campuses. */
    private function campuses()
    {
        return Campus::query()->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds));
    }

    /** "2026-2027": the academic year today falls in, else the one marked current. */
    private function academicYear(): ?string
    {
        $today = now('Asia/Phnom_Penh')->toDateString();
        $year = AcademicYear::query()->whereDate('start_date', '<=', $today)->whereDate('end_date', '>=', $today)->first()
            ?? AcademicYear::query()->where('is_current', true)->first();

        return $year ? "{$year->start_year}-{$year->end_year}" : null;
    }

    /** The study year most students of each batch are in now (re-joiners and repeaters may differ). */
    private function batchYears(): array
    {
        return Student::query()
            ->whereNotNull('batch_id')->whereNotNull('current_year_level')
            ->selectRaw('batch_id, current_year_level, count(*) as total')
            ->groupBy('batch_id', 'current_year_level')
            ->toBase()->get()
            ->sortBy('total')
            ->mapWithKeys(fn ($r) => [$r->batch_id => (int) $r->current_year_level])
            ->all();
    }

    /** Live counts per campus, batch, major, student group and shift. */
    private function counts()
    {
        $config = config('students.monthly_report');
        $active = array_values((array) $config['active']) ?: ['__none__'];

        // The student list as the current user may see it (campus scope, no deleted students).
        $students = Student::query()
            ->when(! empty($this->filters['campus_id']), fn ($q) => $q->where('students.campus_id', $this->filters['campus_id']))
            ->when(! empty($this->filters['batch_id']), fn ($q) => $q->where('students.batch_id', $this->filters['batch_id']))
            ->when(! empty($this->filters['year_level']), fn ($q) => $q->where('students.current_year_level', $this->filters['year_level']))
            ->when(! empty($this->filters['semester']), fn ($q) => $q->where('students.current_semester', $this->filters['semester']))
            ->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('students.degree_type_id', $ids)->orWhereNull('students.degree_type_id')))
            ->select('students.campus_id', 'students.batch_id', 'students.major_id', 'students.class_group_id', 'students.shift_id', 'students.gender')
            // Status of the current semester: the newest term record for the student's current year and semester.
            ->selectSub(
                DB::table('student_term_records as t')
                    ->select('t.status')
                    ->whereColumn('t.student_id', 'students.id')
                    ->whereColumn('t.year_level', 'students.current_year_level')
                    ->whereColumn('t.semester', 'students.current_semester')
                    ->orderByDesc('t.id')
                    ->limit(1),
                'term_status',
            )
            ->toBase();

        $unpaid = array_values((array) ($config['unpaid'] ?? [])) ?: ['__none__'];
        $in = implode(',', array_fill(0, count($active), '?'));
        $inUnpaid = implode(',', array_fill(0, count($unpaid), '?'));

        return DB::query()->fromSub($students, 'x')
            ->select('campus_id', 'batch_id', 'major_id', 'class_group_id', 'shift_id')
            ->selectRaw('count(*) as total')
            ->selectRaw("sum(case when term_status in ({$in}) then 1 else 0 end) as active", $active)
            ->selectRaw("sum(case when term_status in ({$in}) and term_status in ({$inUnpaid}) then 1 else 0 end) as unpaid", [...$active, ...$unpaid])
            ->selectRaw("sum(case when gender = 'F' and term_status in ({$in}) then 1 else 0 end) as female_active", $active)
            ->selectRaw("sum(case when gender = 'F' and term_status in ({$in}) and term_status in ({$inUnpaid}) then 1 else 0 end) as female_unpaid", [...$active, ...$unpaid])
            ->groupBy('campus_id', 'batch_id', 'major_id', 'class_group_id', 'shift_id')
            ->get();
    }
}
