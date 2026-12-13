<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\ChartColor;
use App\Models\ChartCountBand;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\Shift;
use App\Models\StudentSnapshot;
use Illuminate\Support\Str;

/**
 * Detail report of one saved month: every major, split by degree type and shift, for one campus (or all)
 * and one batch (or all). Also a per-batch overview of the same campus and the admins' chart colours.
 * Counts come from the monthly snapshot, so they show the month as it was saved.
 */
class MajorDetailReport
{
    /**
     * @param  array{month?: ?string, campus_id?: ?int, batch_id?: ?int, year_level?: ?int, semester?: ?int}  $filters
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private array $filters, private ?array $campusIds) {}

    public function toArray(): array
    {
        $snapshots = StudentSnapshot::query()->orderByDesc('month')->get(['id', 'month', 'row_count']);
        $snapshot = $snapshots->firstWhere('month', $this->filters['month'] ?? null) ?? $snapshots->first();

        $campuses = Campus::query()->ordered()
            ->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->get()->map(fn (Campus $c) => ['id' => $c->id, 'label' => $c->name_en])->all();

        $base = [
            'months' => $snapshots->map(fn ($s) => ['month' => $s->month, 'label' => MonthlyReport::label($s->month)])->all(),
            'campuses' => $campuses,
            'shifts' => Shift::query()->ordered()->get()->map(fn (Shift $s) => [
                'id' => $s->id, 'label' => $s->name_en, 'short' => $s->code ?? mb_strtoupper(mb_substr($s->name_en, 0, 3)),
            ])->all(),
            'metrics' => collect(MonthlyReport::METRICS)->map(fn ($m, $key) => ['key' => $key, 'label' => $m[0], 'label_kh' => $m[1], 'description' => $m[2]])->values()->all(),
            'colors' => ChartColor::query()->get(['subject_type', 'subject_id', 'shift_id', 'color'])->all(),
            'count_bands' => ChartCountBand::listed(),
        ];

        if (! $snapshot) {
            return $base + ['month' => null];
        }

        $campus = ['campus_id' => $this->filters['campus_id'] ?? null];
        $batch = ['batch_id' => $this->filters['batch_id'] ?? null];
        $term = ['year_level' => $this->filters['year_level'] ?? null, 'semester' => $this->filters['semester'] ?? null];
        $count = fn (array $filters, array $groupBy) => (new MonthlyReport($filters, $this->campusIds))->countRows([$snapshot->id], $groupBy);

        $cells = $count($campus + $batch + $term, ['major_id', 'degree_type_id', 'shift_id']);
        // The batch overview is the whole campus, whichever batch is picked.
        $batchRows = $count($campus + $term, ['batch_id', 'shift_id']);
        // Y1S1 ... Y5S2 overview of the campus and batch, whichever semester is picked.
        $termRows = $count($campus + $batch, ['year_level', 'semester', 'shift_id']);

        $usedMajors = array_unique(array_column($cells, 'major_id'));
        $majors = Major::query()->with('faculty')->get()
            ->filter(fn (Major $m) => $m->is_active || in_array($m->id, $usedMajors, true))
            ->sortBy(fn (Major $m) => [$m->faculty?->sort_order ?? 999, $m->faculty?->name_en, $m->sort_order, $m->name_en])
            ->values();

        $usedDegrees = array_unique(array_column($cells, 'degree_type_id'));
        $batchIds = array_unique(array_column($batchRows, 'batch_id'));

        return $base + [
            'month' => $snapshot->month,
            'month_label' => MonthlyReport::label($snapshot->month),
            'faculties' => Faculty::query()->ordered()->get()->map(fn (Faculty $f) => [
                'id' => $f->id, 'label' => $f->name_en, 'code' => $f->code ?? self::initials($f->name_en),
            ])->all(),
            'majors' => $majors->map(fn (Major $m) => [
                'id' => $m->id, 'label' => $m->name_en, 'code' => $m->code ?? self::initials($m->name_en), 'faculty_id' => $m->faculty_id,
            ])->all(),
            // Bachelor first, then Associate (the order in config), only those with students.
            'degrees' => DegreeType::query()->whereIn('id', array_filter($usedDegrees))->get()
                ->sortBy(fn (DegreeType $d) => [array_search($d->id, MonthlyReport::degreeIds(), true) === false ? 99 : array_search($d->id, MonthlyReport::degreeIds(), true), $d->sort_order])
                ->map(fn (DegreeType $d) => ['id' => $d->id, 'label' => $d->name_en])->values()->all(),
            'batches' => Batch::query()->whereIn('id', array_filter($batchIds))->get()
                ->sortByDesc(fn (Batch $b) => [str_starts_with((string) $b->code, 'B') ? 1 : 0, strlen((string) ($b->code ?? $b->name_en)), $b->code ?? $b->name_en])
                ->map(fn (Batch $b) => ['id' => $b->id, 'label' => $b->code ?? $b->name_en])->values()->all(),
            'cells' => array_map(fn ($r) => [
                'major_id' => $r['major_id'], 'degree_type_id' => $r['degree_type_id'], 'shift_id' => $r['shift_id'], 'values' => $r['values'],
            ], $cells),
            'batch_cells' => array_map(fn ($r) => ['batch_id' => $r['batch_id'], 'shift_id' => $r['shift_id'], 'values' => $r['values']], $batchRows),
            'term_cells' => array_map(fn ($r) => [
                'year_level' => $r['year_level'], 'semester' => $r['semester'], 'shift_id' => $r['shift_id'], 'values' => $r['values'],
            ], $termRows),
            'year_levels' => (int) config('students.sheet_year_levels'),
            'semesters_per_year' => (int) config('students.semesters_per_year'),
        ];
    }

    /** "Computer Science" => "CS", "Accounting" => "ACC" (for majors and faculties without a code). */
    public static function initials(string $name): string
    {
        $words = array_filter(preg_split('/[\s,&\-]+/u', $name), fn ($w) => $w !== '' && ! in_array(Str::lower($w), ['and', 'of', 'the', 'for', 'to'], true));

        // One word: its first three letters ("Accounting" => "ACC", "Law" => "LAW").
        if (count($words) === 1) {
            return mb_strtoupper(mb_substr(reset($words), 0, 3));
        }

        return mb_strtoupper(implode('', array_map(fn ($w) => mb_substr($w, 0, 1), $words))) ?: $name;
    }
}
