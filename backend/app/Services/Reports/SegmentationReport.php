<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Province;
use App\Models\Student;
use App\Models\StudentScholarship;
use App\Services\Certificates\ProvinceMatcher;
use Illuminate\Support\Collection;

/**
 * The "Segmentation Report": where the students of the chosen batches come from, by province of birth and by high
 * school, their grade 12 grade and their scholarship, with female students. One sheet for each campus that has students, then all campuses together (or only
 * that last sheet, when asked).
 *
 * Read live from the main list. Everyone registered in the batch counts, whatever their status now: it describes
 * the intake, not who is still studying.
 */
class SegmentationReport
{
    private ProvinceMatcher $matcher;

    /**
     * @param  'all'|list<int>|null  $chosen  the batches; null = the newest one
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private string|array|null $chosen, private ?int $campusId, private ?array $campusIds, private bool $totalOnly = false)
    {
        $this->matcher = new ProvinceMatcher;
    }

    public function toArray(): array
    {
        $campuses = Campus::query()->when($this->campusIds !== null, fn ($q) => $q->whereIn('id', $this->campusIds))
            ->ordered()->get()->mapWithKeys(fn (Campus $c) => [$c->id => $c->name_en])->all();

        // Newest first; only batches the user has students in.
        $used = $this->students()->distinct()->pluck('batch_id')->all();
        $batches = Batch::query()->whereIn('id', $used)->get()
            ->sortByDesc(fn (Batch $b) => [strlen((string) ($b->code ?: $b->name_en)), $b->code ?: $b->name_en])
            ->mapWithKeys(fn (Batch $b) => [$b->id => $b->code ?: $b->name_en])->all();
        $batchIds = match (true) {
            $this->chosen === 'all' => array_keys($batches),
            $this->chosen !== null => array_values(array_intersect(array_keys($batches), $this->chosen)),
            default => array_slice(array_keys($batches), 0, 1),
        };
        $labels = array_values(array_intersect_key($batches, array_flip($batchIds)));
        $batchLabel = match (true) {
            $labels === [] => null,
            count($labels) === 1 => "Batch {$labels[0]}",
            count($labels) === count($batches) => 'All batches',
            default => 'Batches '.implode(', ', $labels),
        };

        $options = fn (array $list) => collect($list)->map(fn ($label, $id) => ['id' => $id, 'label' => $label])->values()->all();
        $students = $this->students()
            ->whereIn('batch_id', $batchIds)
            ->when($this->campusId !== null, fn ($q) => $q->where('campus_id', $this->campusId))
            ->with(['previousEducation:id,student_id,high_school,grade', 'scholarships:id,student_id,scholarship_type,discount'])
            ->get(['id', 'gender', 'campus_id', 'batch_id', 'place_of_birth', 'place_of_birth_en', 'place_of_birth_kh'])
            // A plain collection: on a model collection, except() means "without these ids".
            ->toBase();

        $provinces = Province::query()->ordered()->get();
        $students->each(function (Student $s) {
            [$s->province_id, $s->other_place] = $this->province($s);
        });
        $schoolNames = $this->schools($students);

        // With several batches, each sheet also says how many come from each.
        $perBatch = count($batchIds) > 1 ? array_intersect_key($batches, array_flip($batchIds)) : [];
        $sheet = fn (string $name, Collection $mine) => $this->sheet($name, $mine, $provinces, $schoolNames, $perBatch);

        $sheets = [];
        if (! $this->totalOnly) {
            foreach ($campuses as $id => $name) {
                $mine = $students->where('campus_id', $id);
                if ($mine->isNotEmpty()) {
                    $sheets[] = $sheet($name, $mine);
                }
            }
        }
        // One campus is already the total, unless only the total was asked for.
        if ($students->isNotEmpty() && ($this->totalOnly || count($sheets) > 1)) {
            $sheets[] = $sheet('All campuses', $students);
        }

        return [
            'batch_ids' => $batchIds,
            'batch_label' => $batchLabel,
            'batches' => $options($batches),
            'campuses' => $options($campuses),
            'reported_at' => now()->toIso8601String(),
            'sheets' => $sheets,
        ];
    }

    /** Student::query() limits the list to the user's campuses and leaves class-only records out. */
    private function students()
    {
        return Student::query()->when(MonthlyReport::degreeIds(), fn ($q, $ids) => $q->where(fn ($w) => $w->whereIn('degree_type_id', $ids)->orWhereNull('degree_type_id')));
    }

    /** @return array{0: int|null, 1: string|null} the province, or the typed place when it is none of them */
    private function province(Student $s): array
    {
        // ខេត្ដ is often typed with the other subscript; other spellings are listed in config.
        $spellings = (array) config('students.segmentation.province_spellings');
        $texts = array_values(array_filter(array_map(
            fn ($t) => str_replace('្ដ', '្ត', trim((string) $t)),
            [$s->place_of_birth, $s->place_of_birth_en, $s->place_of_birth_kh],
        )));
        $texts = array_map(fn ($t) => $spellings[mb_strtolower($t)] ?? $t, $texts);

        $province = $this->matcher->match(...$texts);

        return $province ? [$province->id, null] : [null, $texts[0] ?? null];
    }

    /**
     * The same key for two typed high school names means one school. Differences in writing are removed here
     * (the "វិ." prefix, spaces, "ហស" for ហ៊ុនសែន, letters that look the same typed another way); misspellings
     * are only joined when config lists them.
     */
    public static function schoolKey(?string $name): string
    {
        $key = mb_strtolower(trim((string) $name));
        $key = preg_replace('/[\x{200B}-\x{200D}\s.,\-_()]+/u', '', $key);
        $key = str_replace(['្ដ', 'ឫ', 'ុី'], ['្ត', 'ឬ', '៊ី'], $key);
        $key = str_replace(range('0', '9'), ['០', '១', '២', '៣', '៤', '៥', '៦', '៧', '៨', '៩'], $key);
        // The subscript RO can be typed before or after the other subscript and looks the same.
        $key = preg_replace('/(្រ)(្[\x{1780}-\x{17A2}])/u', '$2$1', $key);
        // "High school", "general and technical high school", "private school": not part of the name.
        // "វិ" also begins real names (វិចិត្រ...), so it is not removed from those.
        $key = preg_replace('/^(វិទ្យាល័យ|វិ(?!ចិត្រ)|highschool)/u', '', $key);
        $key = preg_replace('/^(សាលារៀន|សាលា(?=ប៊ែលធី))/u', '', $key);
        $key = preg_replace('/^(ចំណេះ(ដឹង)?(ទូទៅ|ទុទៅ)(និង)?(បច្ចេកទេស)?|ចប|បច្ចេកទេស)/u', '', $key);
        // ហស is short for ហ៊ុន សែន, with or without the honorifics before it.
        $key = preg_replace('/ហស(?!្)/u', 'ហ៊ុនសែន', $key);

        return preg_replace('/(សម្តេច)?(តេជោ)?(?=ហ៊ុនសែន)/u', '', $key);
    }

    /**
     * Each student's school, misspellings joined, and the name to print for each school: the one in config,
     * else the spelling used most often, so a school has one name on every sheet.
     *
     * @return array<string, string> key => name
     */
    private function schools(Collection $students): array
    {
        $aliases = [];
        $names = [];
        foreach ((array) config('students.segmentation.school_names') as $name => $others) {
            $names[self::schoolKey($name)] = "វិ.{$name}";
            foreach ($others as $other) {
                $aliases[self::schoolKey($other)] = self::schoolKey($name);
            }
        }

        $students->each(function (Student $s) use ($aliases) {
            $key = self::schoolKey($s->previousEducation?->high_school);
            $s->school_key = $aliases[$key] ?? $key;
        });

        return $names + $students->where('school_key', '!=', '')->groupBy('school_key')
            ->map(fn (Collection $mine) => $mine->countBy(fn (Student $s) => trim($s->previousEducation->high_school))->sortDesc()->keys()->first())
            ->all();
    }

    /**
     * One row of a grade or scholarship table: its students, and how many of them are in each batch.
     *
     * @param  array<int, string>  $batches  empty when only one batch is chosen
     */
    private function countRow(string $label, Collection $mine, array $batches): array
    {
        return [
            'label' => $label,
            'per_batch' => array_map(fn ($id) => $mine->where('batch_id', $id)->count(), array_keys($batches)),
            'total' => $mine->count(),
            'female' => $mine->where('gender', 'F')->count(),
        ];
    }

    /** Grade 12 (Bac II) grade, in the order of config; a grade nobody has is left off. */
    private function grades(Collection $students, array $batches): array
    {
        $by = $students->groupBy(fn (Student $s) => mb_strtoupper(trim((string) $s->previousEducation?->grade)));
        $known = (array) config('students.exam_grades');
        $order = [...$known, ...$by->keys()->map(fn ($g) => (string) $g)->diff([...$known, ''])->sort()->all()];

        $rows = [];
        foreach ($order as $grade) {
            if ($by->has($grade)) {
                $rows[] = $this->countRow("Grade {$grade}", $by->get($grade), $batches);
            }
        }
        if ($by->has('')) {
            $rows[] = $this->countRow('Not recorded', $by->get(''), $batches);
        }

        return $rows;
    }

    /**
     * By scholarship group or discount, biggest first. A student with two different ones is counted in both.
     */
    private function scholarships(Collection $students, array $batches, string $field, string $blank): array
    {
        $none = 'No scholarship recorded';
        $groups = [];
        $names = [];
        foreach ($students as $student) {
            $labels = $student->scholarships->map(fn ($s) => $field === 'scholarship_type'
                ? $this->category($s->scholarship_type)
                : ($this->discount($s) ?: $blank));
            // "Staff" and "STAFF" are one type, printed as first seen.
            foreach (($labels->isEmpty() ? collect([$none]) : $labels)->unique(fn ($l) => mb_strtolower($l)) as $label) {
                $key = mb_strtolower($label);
                $names[$key] ??= $label;
                $groups[$key][] = $student;
            }
        }

        $last = [mb_strtolower($blank), mb_strtolower($none)];

        return collect($groups)
            ->map(fn (array $mine, $key) => [$key, $this->countRow($names[$key], collect($mine), $batches)])
            ->sortBy([
                fn (array $a, array $b) => in_array($a[0], $last, true) <=> in_array($b[0], $last, true),
                fn (array $a, array $b) => [$b[1]['total'], $a[1]['label']] <=> [$a[1]['total'], $b[1]['label']],
            ])
            ->map(fn (array $pair) => $pair[1])->values()->all();
    }

    /** The group a scholarship type belongs to; the numbered types (N1, N2, ...) are one line. */
    private function category(?string $type): string
    {
        // A fraction typed in the type box ("0.15") is the discount, not a type: see discount().
        $text = $this->fraction($type) === null ? trim((string) $type) : '';
        $plain = fn (string $v) => mb_strtolower(preg_replace('/[\s.]+/u', '', $v));

        foreach ((array) config('students.segmentation.scholarship_categories') as $name => $words) {
            foreach ($words as $word) {
                if (str_contains($plain($text), $plain($word))) {
                    return $name;
                }
            }
        }

        return match (true) {
            $text === '' => 'No type written',
            // N1, N2, ... are the numbers given at the scholarship exam.
            preg_match('/^N\d+$/i', $text) === 1 => 'Scholarship Exam (N1, N2, …)',
            default => $text,
        };
    }

    /**
     * One percentage however it was typed (asked for 2027-01-02): "15%", "15%%", "15% (680$)", "0.15" and
     * "15$" are all 15%. A "$" figure of 100 or more is money and stays as written, as do words ("SHIFT").
     */
    private function discount(StudentScholarship $line): string
    {
        $text = mb_strtoupper(trim((string) $line->discount));
        if ($text === '') {
            return (string) $this->fraction($line->scholarship_type);
        }

        return match (true) {
            preg_match('/(\d+(?:\.\d+)?)\s*%/', $text, $found) === 1 => (float) $found[1].'%',
            preg_match('/^(\d{1,2})\s*\$$/', $text, $found) === 1 => (int) $found[1].'%',
            default => $this->fraction($text) ?? $text,
        };
    }

    /** "0.15" => "15%"; anything that is not a part of one => null. */
    private function fraction(?string $value): ?string
    {
        $text = trim((string) $value);

        return preg_match('/^0?\.\d+$/', $text) === 1 ? round((float) $text * 100, 2).'%' : null;
    }

    /**
     * How many students of each scholarship group were offered each discount. Money amounts share one column.
     *
     * @return array{columns: list<string>, rows: list<array{label: string, cells: list<int>, total: int}>, totals: list<int>}
     */
    private function matrix(Collection $students): array
    {
        $offer = function (StudentScholarship $line): string {
            $text = $this->discount($line);

            return match (true) {
                $text === '' => 'Not written',
                str_contains($text, '$') => '$ amount',
                default => $text,
            };
        };
        $lines = $students->flatMap(fn (Student $s) => $s->scholarships->map(fn ($line) => [
            'student' => $s->id, 'group' => $this->category($line->scholarship_type), 'offer' => $offer($line),
        ]));

        // Percentages from small to big, then the others, with "Not written" at the end.
        $columns = $lines->pluck('offer')->unique()->sortBy([fn (string $a, string $b) => [$a === 'Not written', ! str_ends_with($a, '%'), (float) $a, $a]
            <=> [$b === 'Not written', ! str_ends_with($b, '%'), (float) $b, $b]])->values();
        $count = fn (Collection $mine) => $columns->map(fn ($c) => $mine->where('offer', $c)->unique('student')->count())->all();

        $rows = $lines->groupBy(fn (array $l) => mb_strtolower($l['group']))
            ->map(fn (Collection $mine) => ['label' => $mine->first()['group'], 'cells' => $count($mine), 'total' => $mine->unique('student')->count()])
            ->sortBy([fn (array $a, array $b) => [$b['total'], $a['label']] <=> [$a['total'], $b['label']]])->values()->all();

        return ['columns' => $columns->all(), 'rows' => $rows, 'totals' => $count($lines)];
    }

    private function sheet(string $campus, Collection $students, Collection $provinces, array $schoolNames, array $batches): array
    {
        $count = fn (string $label, ?string $labelKh, Collection $mine) => [
            'label' => $label,
            'label_kh' => $labelKh,
            'total' => $mine->count(),
            'female' => $mine->where('gender', 'F')->count(),
        ];
        $biggestFirst = fn (array $a, array $b) => [$b['total'], $a['label']] <=> [$a['total'], $b['label']];

        // The schools of one group of students, most students first, "Not recorded" last.
        $schoolsOf = function (Collection $mine) use ($count, $biggestFirst, $schoolNames): array {
            $bySchool = $mine->groupBy('school_key');
            $schools = $bySchool->except([''])->map(fn (Collection $of, $key) => $count($schoolNames[$key], null, $of))->values()->all();
            usort($schools, $biggestFirst);
            if ($bySchool->has('')) {
                $schools[] = $count('Not recorded', 'មិនមានទិន្នន័យ', $bySchool->get(''));
            }

            return $schools;
        };

        // Each entry is [its row, its students].
        $byProvince = $students->whereNotNull('province_id')->groupBy('province_id');
        $places = $provinces->map(function (Province $p) use ($count, $byProvince) {
            $mine = $byProvince->get($p->id, collect());

            return [$count($p->name_en, $p->name_kh, $mine), $mine];
        })->all();
        usort($places, fn (array $a, array $b) => $biggestFirst($a[0], $b[0]));

        $elsewhere = $students->whereNull('province_id')->whereNotNull('other_place')->groupBy('other_place')
            ->map(fn (Collection $mine, $place) => [$count("Other: {$place}", null, $mine), $mine])->values()->all();
        usort($elsewhere, fn (array $a, array $b) => $biggestFirst($a[0], $b[0]));
        $unknown = $students->whereNull('province_id')->whereNull('other_place');
        if ($unknown->isNotEmpty()) {
            $elsewhere[] = [$count('Not recorded', 'មិនមានទិន្នន័យ', $unknown), $unknown];
        }
        // A province nobody comes from is left off the report.
        $places = array_values(array_filter([...$places, ...$elsewhere], fn (array $place) => $place[0]['total'] > 0));

        // A school's own province is not recorded, so it is listed under its students' province: one school
        // can appear under more than one.
        $groups = [];
        foreach ($places as [$row, $mine]) {
            $groups[] = [...$row, 'schools' => $schoolsOf($mine)];
        }

        return [
            'campus_label' => $campus,
            'total' => $students->count(),
            'female' => $students->where('gender', 'F')->count(),
            'batches' => array_values(array_map(fn ($label, $id) => $count($label, null, $students->where('batch_id', $id)), $batches, array_keys($batches))),
            'provinces' => array_column($places, 0),
            'grades' => $this->grades($students, $batches),
            'scholarship_types' => $this->scholarships($students, $batches, 'scholarship_type', 'No type written'),
            'scholarship_discounts' => $this->scholarships($students, $batches, 'discount', 'No discount written'),
            'scholarship_matrix' => $this->matrix($students),
            'school_count' => $students->pluck('school_key')->filter(fn ($key) => $key !== '')->unique()->count(),
            'school_groups' => $groups,
        ];
    }
}
