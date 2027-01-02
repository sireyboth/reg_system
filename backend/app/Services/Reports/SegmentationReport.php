<?php

namespace App\Services\Reports;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\Province;
use App\Models\Student;
use App\Services\Certificates\ProvinceMatcher;
use Illuminate\Support\Collection;

/**
 * The "Segmentation Report": where the students of one batch come from, by province of birth and by high school,
 * with female students. One sheet for each campus that has students, then all campuses together.
 *
 * Read live from the main list. Everyone registered in the batch counts, whatever their status now: it describes
 * the intake, not who is still studying.
 */
class SegmentationReport
{
    private ProvinceMatcher $matcher;

    /**
     * @param  list<int>|null  $campusIds  the user's campuses; null = every campus
     */
    public function __construct(private ?int $batchId, private ?int $campusId, private ?array $campusIds)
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
        $batchId = $this->batchId ?? array_key_first($batches);

        $options = fn (array $list) => collect($list)->map(fn ($label, $id) => ['id' => $id, 'label' => $label])->values()->all();
        $students = $this->students()
            ->where('batch_id', $batchId)
            ->when($this->campusId !== null, fn ($q) => $q->where('campus_id', $this->campusId))
            ->with('previousEducation:id,student_id,high_school')
            ->get(['id', 'gender', 'campus_id', 'place_of_birth', 'place_of_birth_en', 'place_of_birth_kh'])
            // A plain collection: on a model collection, except() means "without these ids".
            ->toBase();

        $provinces = Province::query()->ordered()->get();
        $students->each(function (Student $s) {
            [$s->province_id, $s->other_place] = $this->province($s);
        });
        $schoolNames = $this->schoolNames($students);

        $sheets = [];
        foreach ($campuses as $id => $name) {
            $mine = $students->where('campus_id', $id);
            if ($mine->isNotEmpty()) {
                $sheets[] = $this->sheet($name, $mine, $provinces, $schoolNames);
            }
        }
        // One campus is already the total.
        if (count($sheets) > 1) {
            $sheets[] = $this->sheet('All campuses', $students, $provinces, $schoolNames);
        }

        return [
            'batch_id' => $batchId,
            'batch_label' => $batches[$batchId] ?? null,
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
     * What makes two typed high school names the same school: only differences in writing (the "វិ." prefix,
     * spaces, punctuation, letters that look the same typed another way). Misspelled names stay apart.
     */
    public static function schoolKey(?string $name): string
    {
        $key = mb_strtolower(trim((string) $name));
        $key = preg_replace('/[\x{200B}-\x{200D}\s.,\-_()]+/u', '', $key);
        $key = str_replace(['្ដ', 'ឫ'], ['្ត', 'ឬ'], $key);
        // The subscript RO can be typed before or after the other subscript and looks the same.
        $key = preg_replace('/(្រ)(្[\x{1780}-\x{17A2}])/u', '$2$1', $key);

        return preg_replace('/^(វិទ្យាល័យ|វិ|highschool)/u', '', $key);
    }

    /** key => the spelling used most often, so a school has one name on every sheet. */
    private function schoolNames(Collection $students): array
    {
        return $students->map(fn (Student $s) => trim((string) $s->previousEducation?->high_school))
            ->filter(fn ($name) => self::schoolKey($name) !== '')
            ->groupBy(fn ($name) => self::schoolKey($name))
            ->map(fn (Collection $names) => $names->countBy()->sortDesc()->keys()->first())
            ->all();
    }

    private function sheet(string $campus, Collection $students, Collection $provinces, array $schoolNames): array
    {
        $count = fn (string $label, ?string $labelKh, Collection $mine) => [
            'label' => $label,
            'label_kh' => $labelKh,
            'total' => $mine->count(),
            'female' => $mine->where('gender', 'F')->count(),
        ];
        $biggestFirst = fn (array $a, array $b) => [$b['total'], $a['label']] <=> [$a['total'], $b['label']];

        // Every province is listed, also with nobody in it.
        $byProvince = $students->whereNotNull('province_id')->groupBy('province_id');
        $rows = $provinces->map(fn (Province $p) => $count($p->name_en, $p->name_kh, $byProvince->get($p->id, collect())))->all();
        usort($rows, $biggestFirst);

        $elsewhere = $students->whereNull('province_id')->whereNotNull('other_place')->groupBy('other_place')
            ->map(fn (Collection $mine, $place) => $count("Other: {$place}", null, $mine))->values()->all();
        usort($elsewhere, $biggestFirst);
        $unknown = $students->whereNull('province_id')->whereNull('other_place');
        if ($unknown->isNotEmpty()) {
            $elsewhere[] = $count('Not recorded', 'មិនមានទិន្នន័យ', $unknown);
        }

        $bySchool = $students->groupBy(fn (Student $s) => self::schoolKey($s->previousEducation?->high_school));
        $schools = $bySchool->except([''])->map(fn (Collection $mine, $key) => $count($schoolNames[$key], null, $mine))->values()->all();
        usort($schools, $biggestFirst);
        $schoolCount = count($schools);
        if ($bySchool->has('')) {
            $schools[] = $count('Not recorded', 'មិនមានទិន្នន័យ', $bySchool->get(''));
        }

        return [
            'campus_label' => $campus,
            'total' => $students->count(),
            'female' => $students->where('gender', 'F')->count(),
            'provinces' => [...$rows, ...$elsewhere],
            'school_count' => $schoolCount,
            'schools' => $schools,
        ];
    }
}
