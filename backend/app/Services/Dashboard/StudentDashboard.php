<?php

namespace App\Services\Dashboard;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\LookupModel;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use App\Models\StudentPreviousEducation;
use App\Models\StudentScholarship;
use Carbon\CarbonImmutable;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Figures for the dashboard, built from the student registrations. Every figure respects the same
 * filters (batch, campus, faculty, shift), so the page can be narrowed to, say, B24 at one campus.
 *
 * Grouping by month or weekday is done in PHP rather than with date functions, so the same code runs
 * on SQLite and MySQL.
 */
class StudentDashboard
{
    private CarbonImmutable $today;

    /** @var array<string, array<string, string>> option type => code => English name */
    private array $optionNames;

    public function __construct(private array $filters)
    {
        $this->today = CarbonImmutable::today();
        $this->optionNames = LookupOption::query()->orderBy('sort_order')->get()
            ->groupBy('type')
            ->map(fn (Collection $items) => $items->pluck('name_en', 'code')->all())
            ->all();
    }

    public function toArray(): array
    {
        return [
            'generated_at' => now()->toIso8601String(),
            'filters' => $this->filterOptions(),
            'totals' => $this->totals(),
            'batches' => $this->batches(),
            'gender_by_faculty' => $this->genderByFaculty(),
            'monthly' => $this->monthly(),
            'weekly' => $this->weekly(),
            'majors' => $this->majors(),
            'term_status' => $this->termStatus(),
            'active_groups' => $this->activeGroups(),
            'breakdowns' => [
                'shift' => $this->countBy('shift_id', Shift::class),
                'degree' => $this->countBy('degree_type_id', DegreeType::class),
                'year' => $this->byYearLevel(),
                'paid' => $this->countByOption('paid_option_id', 'paid_from_acc'),
            ],
            'high_school' => $this->highSchool(),
            'scholarships' => $this->scholarships(),
            'recent' => $this->recent(),
        ];
    }

    private function base(): Builder
    {
        return Student::query()->filter($this->filters);
    }

    private function ids(): Builder
    {
        return $this->base()->select('students.id');
    }

    // ---- Sections -------------------------------------------------------------------------

    private function totals(): array
    {
        $last30 = $this->today->subDays(29);
        $prev30 = $this->today->subDays(59);

        $genders = $this->base()->select('gender', DB::raw('count(*) as total'))->groupBy('gender')->pluck('total', 'gender');

        return [
            'registrations' => $this->base()->count(),
            'students' => $this->base()->distinct()->count('student_code'),
            'female' => (int) ($genders['F'] ?? 0),
            'male' => (int) ($genders['M'] ?? 0),
            'new_last_30' => $this->base()->whereDate('registered_at', '>=', $last30)->count(),
            'new_prev_30' => $this->base()->whereDate('registered_at', '>=', $prev30)->whereDate('registered_at', '<', $last30)->count(),
            'this_month' => $this->base()->whereDate('registered_at', '>=', $this->today->startOfMonth())->count(),
            'status_new' => $this->base()->where('status', 'new')->count(),
            'scholarship_students' => $this->base()->whereHas('scholarships')->count(),
            'absent' => $this->base()->whereNotNull('absent_option_id')->count(),
            // The Monthly Report's status codes: Unpaid is the semester status, never "PAID From ACC".
            'active' => $this->withCurrentStatus($this->base(), config('students.monthly_report.active'))->count(),
            'dropped' => $this->withCurrentStatus($this->base(), config('students.monthly_report.drop'))->count(),
            'unpaid' => $this->withCurrentStatus($this->base(), config('students.monthly_report.unpaid'))->count(),
            'transferred' => $this->transferredIn(),
        ];
    }

    /** Registrations whose current semester has one of these statuses. */
    private function withCurrentStatus(Builder $query, array $codes): Builder
    {
        return $query->whereHas('termRecords', fn (Builder $q) => $q->whereIn('status', $codes)
            ->whereColumn('student_term_records.year_level', 'students.current_year_level')
            ->whereColumn('student_term_records.semester', 'students.current_semester'));
    }

    /** Active students who came from another school: the Transferred status, or transfer details. */
    private function transferredIn(): int
    {
        return $this->withCurrentStatus($this->base(), config('students.monthly_report.active'))
            ->where(fn (Builder $q) => $q->whereHas('transfer')
                ->orWhere(fn (Builder $w) => $this->withCurrentStatus($w, config('students.monthly_report.transferred'))))
            ->count();
    }

    /** The latest batches (by code), with how many registrations are status "New". */
    private function batches(): array
    {
        $rows = $this->base()
            ->select('batch_id', DB::raw('count(*) as total'), DB::raw("sum(case when status = 'new' then 1 else 0 end) as new_total"))
            ->groupBy('batch_id')->get()->keyBy('batch_id');
        $batches = Batch::query()->whereIn('id', $rows->keys())->get()
            ->sortBy(fn (Batch $b) => [strlen((string) $b->code), $b->code, $b->id])->values()->take(-6);

        return $batches->map(fn (Batch $b) => [
            'id' => $b->id,
            'label' => $b->code ?? $b->name_en,
            'total' => (int) $rows[$b->id]->total,
            'new' => (int) $rows[$b->id]->new_total,
        ])->values()->all();
    }

    private function genderByFaculty(): array
    {
        $rows = $this->base()
            ->join('majors', 'majors.id', '=', 'students.major_id')
            ->select('majors.faculty_id', 'students.gender', DB::raw('count(*) as total'))
            ->groupBy('majors.faculty_id', 'students.gender')->get();
        $faculties = Faculty::query()->whereIn('id', $rows->pluck('faculty_id')->unique())->get()->keyBy('id');

        return $rows->groupBy('faculty_id')->map(fn (Collection $g, $facultyId) => [
            'id' => (int) $facultyId,
            'label' => $faculties[$facultyId]?->name_en ?? 'Unknown',
            'female' => (int) $g->where('gender', 'F')->sum('total'),
            'male' => (int) $g->where('gender', 'M')->sum('total'),
        ])->sortByDesc(fn ($f) => $f['female'] + $f['male'])->values()->all();
    }

    /** Registrations per month for the last 12 months (by Date Register). */
    private function monthly(): array
    {
        $from = $this->today->startOfMonth()->subMonths(11);
        $counts = $this->base()->whereDate('registered_at', '>=', $from)->pluck('registered_at')
            ->countBy(fn ($date) => CarbonImmutable::parse($date)->format('Y-m'));

        return collect(range(0, 11))->map(function (int $i) use ($from, $counts) {
            $month = $from->addMonths($i);

            return ['month' => $month->format('Y-m'), 'label' => $month->format('M Y'), 'total' => (int) ($counts[$month->format('Y-m')] ?? 0)];
        })->all();
    }

    /** Registrations per week for the last 12 weeks (weeks start on Monday). */
    private function weekly(): array
    {
        $from = $this->today->startOfWeek()->subWeeks(11);
        $counts = $this->base()->whereDate('registered_at', '>=', $from)->pluck('registered_at')
            ->countBy(fn ($date) => CarbonImmutable::parse($date)->startOfWeek()->toDateString());

        return collect(range(0, 11))->map(function (int $i) use ($from, $counts) {
            $week = $from->addWeeks($i);

            return ['week' => $week->toDateString(), 'total' => (int) ($counts[$week->toDateString()] ?? 0)];
        })->all();
    }

    private function majors(): array
    {
        $rows = $this->base()->select('major_id', DB::raw('count(*) as total'))->groupBy('major_id')->orderByDesc('total')->get();
        $majors = Major::query()->whereIn('id', $rows->pluck('major_id'))->get()->keyBy('id');

        return $rows->map(fn ($r) => [
            'id' => $r->major_id,
            'label' => $majors[$r->major_id]?->name_en ?? 'Unknown',
            'faculty_id' => $majors[$r->major_id]?->faculty_id,
            'total' => (int) $r->total,
        ])->all();
    }

    /** Status of each registration's current semester (Active, Retake Subject, Dropout...). */
    private function termStatus(): array
    {
        $counts = DB::table('student_term_records as t')
            ->joinSub($this->base()->select('students.id', 'students.current_year_level', 'students.current_semester'), 's', 's.id', '=', 't.student_id')
            ->whereColumn('t.year_level', 's.current_year_level')
            ->whereColumn('t.semester', 's.current_semester')
            ->select('t.status', DB::raw('count(distinct t.student_id) as total'))
            ->groupBy('t.status')->pluck('total', 'status');

        $withTerm = $this->base()->whereNotNull('current_year_level')->count();
        $rows = collect($this->optionNames['term_status'] ?? [])
            ->map(fn (string $name, string $code) => ['code' => $code, 'label' => $name, 'total' => (int) ($counts[$code] ?? 0)])
            ->values();
        // Codes no longer in Academic Setup still count.
        foreach ($counts as $code => $total) {
            if (! isset($this->optionNames['term_status'][$code])) {
                $rows->push(['code' => $code, 'label' => $code, 'total' => (int) $total]);
            }
        }

        return [
            'with_term' => $withTerm,
            'without_term' => $this->base()->whereNull('current_year_level')->count(),
            'items' => $rows->sortByDesc('total')->values()->all(),
        ];
    }

    /**
     * ACTIVE students per batch, major, shift and degree. A registration is ACTIVE when its current
     * semester status is one of `students.active_term_statuses` (Active, Campus Move In, Re-enrolled, Transferred,
     * Unpaid); each status is also counted on its own.
     */
    private function activeGroups(): array
    {
        $codes = config('students.active_term_statuses');
        $keys = ['batch_id', 'major_id', 'shift_id', 'degree_type_id'];

        $query = DB::table('student_term_records as t')
            ->joinSub($this->base()->select('students.id', 'students.current_year_level', 'students.current_semester', ...array_map(fn ($k) => "students.$k", $keys)), 's', 's.id', '=', 't.student_id')
            ->whereColumn('t.year_level', 's.current_year_level')
            ->whereColumn('t.semester', 's.current_semester')
            ->whereIn('t.status', $codes)
            ->select(...array_map(fn ($k) => "s.$k", $keys))
            ->addSelect(DB::raw('count(distinct t.student_id) as total'))
            ->groupBy(...array_map(fn ($k) => "s.$k", $keys));
        foreach ($codes as $i => $code) {
            $query->addSelect(DB::raw("count(distinct case when t.status = ? then t.student_id end) as c{$i}"))->addBinding($code, 'select');
        }
        $rows = $query->get();

        $batches = Batch::query()->whereIn('id', $rows->pluck('batch_id')->filter()->unique())->get()->keyBy('id');
        $majors = Major::query()->whereIn('id', $rows->pluck('major_id')->filter()->unique())->get()->keyBy('id');
        $shifts = Shift::query()->whereIn('id', $rows->pluck('shift_id')->filter()->unique())->get()->keyBy('id');
        $degrees = DegreeType::query()->whereIn('id', $rows->pluck('degree_type_id')->filter()->unique())->get()->keyBy('id');

        $items = $rows->map(fn ($r) => [
            'batch_id' => $r->batch_id,
            'batch' => ($b = $batches[$r->batch_id] ?? null) ? ($b->code ?? $b->name_en) : null,
            'major_id' => $r->major_id,
            'major' => $majors[$r->major_id]?->name_en ?? null,
            'shift_id' => $r->shift_id,
            'shift' => $shifts[$r->shift_id]?->name_en ?? null,
            'degree_type_id' => $r->degree_type_id,
            'degree' => $degrees[$r->degree_type_id]?->name_en ?? null,
            'counts' => collect($codes)->mapWithKeys(fn ($code, $i) => [$code => (int) $r->{"c{$i}"}])->all(),
            'total' => (int) $r->total,
        ])
            // Newest batch first (B25 before B24, B9 after B10), then major, shift and degree in setup order.
            ->sortBy([
                fn ($a, $b) => [strlen((string) $b['batch']), (string) $b['batch']] <=> [strlen((string) $a['batch']), (string) $a['batch']],
                fn ($a, $b) => strcmp((string) $a['major'], (string) $b['major']),
                fn ($a, $b) => ($shifts[$a['shift_id']]->sort_order ?? PHP_INT_MAX) <=> ($shifts[$b['shift_id']]->sort_order ?? PHP_INT_MAX),
                fn ($a, $b) => ($degrees[$a['degree_type_id']]->sort_order ?? PHP_INT_MAX) <=> ($degrees[$b['degree_type_id']]->sort_order ?? PHP_INT_MAX),
            ])->values();

        return [
            'statuses' => collect($codes)->map(fn ($code) => ['code' => $code, 'label' => $this->optionNames['term_status'][$code] ?? $code])->all(),
            'totals' => collect($codes)->mapWithKeys(fn ($code) => [$code => $items->sum(fn ($i) => $i['counts'][$code])])->all(),
            'total' => $items->sum('total'),
            'rows' => $items->all(),
        ];
    }

    /** @param class-string<LookupModel> $model */
    private function countBy(string $column, string $model): array
    {
        $rows = $this->base()->select($column, DB::raw('count(*) as total'))->groupBy($column)->pluck('total', $column);
        $items = $model::query()->ordered()->whereIn('id', $rows->keys()->filter())->get();

        $result = $items->map(fn (LookupModel $m) => ['id' => $m->id, 'label' => $m->name_en, 'total' => (int) $rows[$m->id]])->values();
        if (isset($rows[''])) {
            $result->push(['id' => null, 'label' => 'Not set', 'total' => (int) $rows['']]);
        }

        return $result->all();
    }

    private function countByOption(string $column, string $type): array
    {
        $rows = $this->base()->select($column, DB::raw('count(*) as total'))->groupBy($column)->pluck('total', $column);
        $options = LookupOption::query()->where('type', $type)->orderBy('sort_order')->get();

        $result = $options->filter(fn ($o) => isset($rows[$o->id]))
            ->map(fn ($o) => ['id' => $o->id, 'label' => $o->name_en, 'total' => (int) $rows[$o->id]])->values();
        if (isset($rows[''])) {
            $result->push(['id' => null, 'label' => 'Not set', 'total' => (int) $rows['']]);
        }

        return $result->all();
    }

    private function byYearLevel(): array
    {
        $rows = $this->base()->select('current_year_level', DB::raw('count(*) as total'))->groupBy('current_year_level')->pluck('total', 'current_year_level');

        return $rows->sortKeys()->map(fn ($total, $year) => [
            'id' => $year === '' ? null : (int) $year,
            'label' => $year === '' ? 'No semester yet' : "Year {$year}",
            'total' => (int) $total,
        ])->values()->all();
    }

    private function highSchool(): array
    {
        $records = StudentPreviousEducation::query()->whereIn('student_id', $this->ids());
        $results = (clone $records)->select('exam_result', DB::raw('count(*) as total'))->groupBy('exam_result')->pluck('total', 'exam_result');
        $grades = (clone $records)->whereNotNull('grade')->select('grade', DB::raw('count(*) as total'))->groupBy('grade')->pluck('total', 'grade');

        $total = $this->base()->count();
        $known = (int) $results->except([''])->sum();

        return [
            'results' => [
                ...collect(config('students.exam_results'))->map(fn ($labels, $code) => [
                    'code' => $code, 'label' => $labels['en'], 'total' => (int) ($results[$code] ?? 0),
                ])->values()->all(),
                ['code' => null, 'label' => 'Not recorded', 'total' => $total - $known],
            ],
            'grades' => collect(config('students.exam_grades'))
                ->map(fn ($grade) => ['grade' => $grade, 'total' => (int) ($grades[$grade] ?? 0)])->all(),
        ];
    }

    private function scholarships(): array
    {
        $rows = StudentScholarship::query()->whereIn('student_id', $this->ids())
            ->select('source', DB::raw('count(distinct student_id) as total'))->groupBy('source')->pluck('total', 'source');

        return collect(config('students.scholarship_sources'))
            ->map(fn ($labels, $code) => ['code' => $code, 'label' => $labels['en'], 'label_kh' => $labels['kh'], 'total' => (int) ($rows[$code] ?? 0)])
            ->values()->all();
    }

    private function recent(): array
    {
        return $this->base()
            ->with(['major', 'batch', 'shift', 'termRecords'])
            ->orderByRaw('registered_at is null')->orderByDesc('registered_at')->orderByDesc('id')
            ->limit(8)->get()
            ->map(function (Student $s) {
                $term = $s->termRecords->first(fn ($t) => $t->year_level === $s->current_year_level && $t->semester === $s->current_semester);

                return [
                    'id' => $s->id,
                    'student_code' => $s->student_code,
                    'name_en' => $s->name_en,
                    'name_kh' => $s->name_kh,
                    'gender' => $s->gender,
                    'major' => $s->major?->name_en,
                    'batch' => $s->batch?->code ?? $s->batch?->name_en,
                    'shift' => $s->shift?->name_en,
                    'registered_at' => $s->registered_at?->toDateString(),
                    'current_term' => $s->current_year_level ? "Y{$s->current_year_level}S{$s->current_semester}" : null,
                    'term_status' => $term?->status,
                    'term_status_label' => $term ? ($this->optionNames['term_status'][$term->status] ?? $term->status) : null,
                    'status' => $s->status,
                    'status_label' => $s->status ? ($this->optionNames['student_status'][$s->status] ?? $s->status) : null,
                ];
            })->all();
    }

    /** The dashboard's own filter lists, so it works for users who cannot open Academic Setup. */
    private function filterOptions(): array
    {
        $list = fn (string $model) => $model::query()->ordered()->get()
            ->map(fn (LookupModel $m) => ['id' => $m->id, 'label' => $m->code && $model === Batch::class ? $m->code : $m->name_en])->all();

        return [
            'batches' => $list(Batch::class),
            // Users limited to some campuses only get those campuses as a filter.
            'campuses' => array_values(array_filter($list(Campus::class), fn ($c) => request()->user()?->canAccessCampus($c['id']) ?? true)),
            'faculties' => $list(Faculty::class),
            // faculty_id lets the page narrow the list to the chosen faculty.
            'majors' => Major::query()->ordered()->get()
                ->map(fn (Major $m) => ['id' => $m->id, 'label' => $m->name_en, 'faculty_id' => $m->faculty_id])->all(),
            'shifts' => $list(Shift::class),
        ];
    }
}
