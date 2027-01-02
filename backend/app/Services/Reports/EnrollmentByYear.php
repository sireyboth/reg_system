<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\ChartColor;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * "Students by Year": who is studying now (by campus, major, shift or batch and year level), and how each
 * batch's numbers move from Y1S1 to Y5S2. Read live from the main list, every figure with female students,
 * for all report degrees together and for each degree on its own.
 *
 *  - Studying now: the current semester status is one of the Monthly Report's active codes.
 *  - A semester's count: students whose record for that semester has an active status (the same rule as
 *    "Yearly statistics" on Monthly Statistics). Dropped: the record has a drop status.
 *  - Add Subject and Retake Subject are in neither list, so they never count here.
 */
class EnrollmentByYear
{
    private const GROUPS = ['faculty' => 'faculty_id', 'campus' => 'campus_id', 'major' => 'major_id', 'shift' => 'shift_id', 'batch' => 'batch_id'];

    /** @param  array<string, mixed>  $filters  faculty_id, campus_id, major_id, shift_id, batch_id */
    public function __construct(private array $filters = []) {}

    public function toArray(): array
    {
        $config = config('students.monthly_report');
        $active = array_flip((array) $config['active']);
        $drop = array_flip((array) $config['drop']);
        $degreeIds = MonthlyReport::degreeIds();
        ['students' => $students, 'records' => $records, 'names' => $names, 'facultyOf' => $facultyOf] = $this->load();

        $years = (int) config('students.sheet_year_levels', 5);
        $semesters = (int) config('students.semesters_per_year', 2);
        $terms = [];
        foreach (range(1, $years) as $y) {
            foreach (range(1, $semesters) as $s) {
                $terms[] = "{$y}-{$s}";
            }
        }

        $degrees = DegreeType::query()->whereIn('id', $degreeIds)->get()->sortBy(fn ($d) => array_search($d->id, $degreeIds))->values();
        $sections = [['key' => 'all', 'label' => 'All degrees', ...$this->section($students, $records, $terms, $years, $names, $active, $drop)]];
        foreach ($degrees as $degree) {
            $sections[] = ['key' => (string) $degree->id, 'label' => $degree->name_en, ...$this->section($students->where('degree_type_id', $degree->id), $records, $terms, $years, $names, $active, $drop)];
        }

        return [
            'terms' => array_map(fn ($t) => 'Y'.str_replace('-', 'S', $t), $terms),
            'year_levels' => $years,
            'semesters_per_year' => $semesters,
            'options' => collect($names)->map(fn (array $list, string $group) => collect($list)->map(fn ($label, $id) => ['id' => $id, 'label' => $label]
                + match ($group) {
                    'major' => ['faculty_id' => $facultyOf[$id] ?? null],
                    'faculty' => self::facultyColours()[$id],
                    default => [],
                })->values()->all())->all(),
            'sections' => $sections,
        ];
    }

    /**
     * The students the filters leave, their semester records ("year-semester" => status), and the names of
     * every group. Shared with the printed Faculty and Major sheet, so both count the same people.
     *
     * @return array{students: Collection, records: array<int, array<string, string>>, names: array<string, array<int, string>>, facultyOf: Collection}
     */
    public function load(): array
    {
        $degreeIds = MonthlyReport::degreeIds();

        // Student::query() limits the list to the user's campuses and leaves class-only records out.
        $students = Student::query()
            ->when($degreeIds, fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')))
            ->get(['id', 'gender', 'campus_id', 'major_id', 'shift_id', 'batch_id', 'degree_type_id', 'current_year_level', 'current_semester']);

        // A student's faculty is their major's.
        $facultyOf = Major::query()->pluck('faculty_id', 'id');
        foreach ($students as $s) {
            $s->faculty_id = $facultyOf[$s->major_id] ?? null;
        }

        // Options come from the unfiltered list, so a chosen filter does not hide the other choices.
        $names = $this->names($students);
        foreach (self::GROUPS as $column) {
            if (! empty($this->filters[$column])) {
                $students = $students->where($column, (int) $this->filters[$column]);
            }
        }

        $records = [];
        foreach ($students->pluck('id')->chunk(1000) as $ids) {
            // Oldest first, so the newest record of a semester wins.
            foreach (DB::table('student_term_records')->whereIn('student_id', $ids->all())->orderBy('id')->get(['student_id', 'year_level', 'semester', 'status']) as $r) {
                $records[$r->student_id]["{$r->year_level}-{$r->semester}"] = $r->status;
            }
        }

        return ['students' => $students, 'records' => $records, 'names' => $names, 'facultyOf' => $facultyOf];
    }

    /** One degree (or all of them): studying now per group, and each batch semester by semester. */
    private function section(Collection $students, array $records, array $terms, int $years, array $names, array $active, array $drop): array
    {
        $now = $students->filter(function ($s) use ($records, $active) {
            $status = $records[$s->id]["{$s->current_year_level}-{$s->current_semester}"] ?? null;

            return $status !== null && isset($active[$status]);
        });

        // [all, female] for Y1..Y5 and in total. A student further on than the sheet counts in the last year.
        $byYear = function (Collection $mine) use ($years) {
            $cells = array_fill(0, $years, [0, 0]);
            $total = [0, 0];
            foreach ($mine as $s) {
                $i = min(max((int) $s->current_year_level, 1), $years) - 1;
                $female = (int) ($s->gender === 'F');
                $cells[$i][0]++;
                $cells[$i][1] += $female;
                $total[0]++;
                $total[1] += $female;
            }

            return ['years' => $cells, 'total' => $total];
        };

        $groups = [];
        foreach (self::GROUPS as $name => $column) {
            $mine = $now->groupBy(fn ($s) => (int) $s->{$column});
            $groups[$name] = collect($names[$name])->filter(fn ($label, $id) => $mine->has($id))
                ->map(fn ($label, $id) => ['id' => $id, 'label' => $label, ...$byYear($mine[$id])])->values()->all();
        }

        $byBatch = $students->groupBy(fn ($s) => (int) $s->batch_id);
        $batches = collect($names['batch'])->filter(fn ($label, $id) => $byBatch->has($id))->map(function ($label, $id) use ($byBatch, $records, $terms, $active, $drop) {
            $cells = [];
            foreach ($terms as $term) {
                // [studying, female, dropped, female dropped]
                $cell = [0, 0, 0, 0];
                foreach ($byBatch[$id] as $s) {
                    $status = $records[$s->id][$term] ?? null;
                    $at = $status === null ? null : (isset($active[$status]) ? 0 : (isset($drop[$status]) ? 2 : null));
                    if ($at !== null) {
                        $cell[$at]++;
                        $cell[$at + 1] += (int) ($s->gender === 'F');
                    }
                }
                // Nothing recorded: the batch has not reached this semester (or it was never filled in).
                $cells[] = $cell === [0, 0, 0, 0] ? null : $cell;
            }

            return ['id' => $id, 'label' => $label, 'older' => $this->isOlder($label), 'terms' => $cells];
        })->values()->all();

        return ['now' => $byYear($now), 'groups' => $groups, 'batches' => $batches, 'majors' => $this->majors($students, $now, $records, $names, $drop, $byYear)];
    }

    /**
     * For a dean: each major for all together, per campus and per shift. Studying now by year level, those
     * whose current semester has a drop status, and how many registered in each batch (whatever happened to
     * them since).
     */
    private function majors(Collection $students, Collection $now, array $records, array $names, array $drop, \Closure $byYear): array
    {
        $dropped = $students->filter(function ($s) use ($records, $drop) {
            $status = $records[$s->id]["{$s->current_year_level}-{$s->current_semester}"] ?? null;

            return $status !== null && isset($drop[$status]);
        });
        $pair = fn (Collection $mine) => [$mine->count(), $mine->where('gender', 'F')->count()];
        $figures = fn (Collection $all, Collection $studying, Collection $left) => [
            ...$byYear($studying),
            'dropped' => $pair($left),
            'intake' => (object) $all->groupBy(fn ($s) => (int) $s->batch_id)->map($pair)->all(),
        ];

        $rows = [];
        $codes = Major::query()->pluck('code', 'id');
        foreach ($names['major'] as $id => $label) {
            $all = $students->where('major_id', $id);
            if ($all->isEmpty()) {
                continue;
            }
            $studying = $now->where('major_id', $id);
            $left = $dropped->where('major_id', $id);
            $campuses = [];
            foreach ($names['campus'] as $campus => $name) {
                if (($here = $all->where('campus_id', $campus))->isNotEmpty()) {
                    $campuses[] = ['id' => $campus, 'label' => $name, ...$figures($here, $studying->where('campus_id', $campus), $left->where('campus_id', $campus))];
                }
            }
            $shifts = [];
            foreach ($names['shift'] as $shift => $name) {
                if (($here = $all->where('shift_id', $shift))->isNotEmpty()) {
                    $shifts[] = ['id' => $shift, 'label' => $name, ...$figures($here, $studying->where('shift_id', $shift), $left->where('shift_id', $shift))];
                }
            }
            $rows[] = ['id' => $id, 'label' => $label, 'code' => $codes[$id] ?: MajorDetailReport::initials($label), 'faculty_id' => $all->first()->faculty_id, 'campuses' => $campuses, 'shifts' => $shifts, ...$figures($all, $studying, $left)];
        }

        // Majors of one faculty sit together, faculties in the Academic Setup order, majors without one last.
        $colours = self::facultyColours();

        return collect($rows)->sortBy(fn (array $r) => $colours[$r['faculty_id']]['rank'] ?? PHP_INT_MAX)->values()->all();
    }

    /**
     * What a faculty is coloured by: the colour saved in "Chart colours", otherwise the screen picks a
     * default from its place in the list. The same on every report, so a faculty keeps its colour.
     *
     * @return array<int, array{rank: int, color: ?string}>
     */
    public static function facultyColours(): array
    {
        $saved = ChartColor::query()->where('subject_type', 'faculty')->whereNull('shift_id')->pluck('color', 'subject_id');

        return Faculty::query()->ordered()->pluck('id')->values()
            ->mapWithKeys(fn ($id, $rank) => [$id => ['rank' => $rank, 'color' => $saved[$id] ?? null]])->all();
    }

    /** Batches before the first one shown in full (e.g. B20 and earlier). */
    private function isOlder(string $label): bool
    {
        $number = fn (string $code) => preg_match('/^B(\d+)$/i', $code, $m) ? (int) $m[1] : null;
        $mine = $number($label);
        $from = $number((string) config('students.monthly_report.detail_from_batch'));

        return $mine !== null && $from !== null && $mine < $from;
    }

    /** @return array<string, array<int, string>> group => id => label, for what the list actually holds */
    private function names(Collection $students): array
    {
        $ids = fn (string $column) => $students->pluck($column)->filter()->unique()->all();
        $pick = fn ($query, string $column, \Closure $label) => $query->whereIn('id', $ids($column))->get()->mapWithKeys(fn ($m) => [$m->id => $label($m)])->all();

        $batches = $pick(Batch::query(), 'batch_id', fn ($b) => $b->code ?: $b->name_en);
        uasort($batches, fn ($a, $b) => strnatcasecmp($b, $a)); // newest first

        return [
            'faculty' => $pick(Faculty::query()->ordered(), 'faculty_id', fn ($f) => $f->name_en),
            'campus' => $pick(Campus::query()->ordered(), 'campus_id', fn ($c) => $c->name_en),
            'major' => $pick(Major::query()->orderBy('name_en'), 'major_id', fn ($m) => $m->name_en),
            'shift' => $pick(Shift::query()->ordered(), 'shift_id', fn ($s) => $s->name_en),
            'batch' => $batches,
        ];
    }
}
