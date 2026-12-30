<?php

namespace App\Services\Setup;

use App\Models\AcademicYear;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\LookupModel;
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Province;
use App\Models\Shift;
use Illuminate\Support\Facades\DB;
use InvalidArgumentException;

/**
 * Exports every Academic Setup list to one JSON document and loads it back.
 *
 * The committed copy lives in database/data/academic-setup.json and is loaded by
 * AcademicSetupSeeder, so every local database gets the same faculties, majors, batches...
 *
 * Rows are matched by `code`, or by English name when they have no code (faculties and majors
 * created by the Excel import have none). Links between lists (a major's faculty, a group's
 * major / shift / campus) use the same reference: the code, else the English name.
 */
class AcademicSetupTransfer
{
    public const FORMAT_VERSION = 1;

    public static function defaultPath(): string
    {
        return database_path('data/academic-setup.json');
    }

    /** Simple lists: JSON key => [model, extra columns]. Order matters for import (parents first). */
    private const SIMPLE = [
        'campuses' => [Campus::class, []],
        'faculties' => [Faculty::class, []],
        'degree_types' => [DegreeType::class, ['duration_years']],
        'shifts' => [Shift::class, []],
        'provinces' => [Province::class, ['kind']],
        'batches' => [Batch::class, ['start_year']],
        'intakes' => [Intake::class, ['start_date']],
        'academic_years' => [AcademicYear::class, ['start_year', 'end_year', 'is_current']],
    ];

    private const DATE_COLUMNS = ['start_date'];

    /** Files exported before academic years became year-only carry full dates: take the year from them. */
    private const YEAR_FROM_DATE = ['start_year' => 'start_date', 'end_year' => 'end_date'];

    /** What the last import() could not link: list of [list, name, message]. */
    public array $problems = [];

    public function export(): array
    {
        $data = ['format' => self::FORMAT_VERSION, 'exported_at' => now()->toIso8601String()];

        foreach (self::SIMPLE as $key => [$model, $extra]) {
            $data[$key] = $model::query()->ordered()->get()->map(fn (LookupModel $row) => $this->row($row, $extra))->all();
        }

        $data['majors'] = Major::query()->with('faculty')->ordered()->get()
            ->map(fn (Major $m) => [...$this->row($m), 'faculty' => $this->ref($m->faculty)])->all();

        $data['class_groups'] = ClassGroup::query()->with(['major', 'shift', 'campus'])->ordered()->get()
            ->map(fn (ClassGroup $g) => [
                ...$this->row($g, ['year_level']),
                'major' => $this->ref($g->major),
                'shift' => $this->ref($g->shift),
                'campus' => $this->ref($g->campus),
            ])->all();

        $options = [];
        foreach (array_keys(config('students.option_types')) as $type) {
            $options[$type] = [];
        }
        foreach (LookupOption::query()->ordered()->get() as $option) {
            $options[$option->type][] = $this->row($option);
        }
        $data['options'] = $options;

        return [...$data, ...(new CourseListsTransfer)->export()];
    }

    public function exportJson(): string
    {
        return json_encode($this->export(), JSON_PRETTY_PRINT | JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES)."\n";
    }

    /**
     * Loads an exported document. Rows that are missing locally are created. Rows that already
     * exist are left as they are, unless $overwrite is true (then they take the file's values).
     *
     * @return array<string, array{created: int, updated: int, skipped: int}>
     */
    public function import(array $data, bool $overwrite = false): array
    {
        if (($data['format'] ?? null) !== self::FORMAT_VERSION) {
            throw new InvalidArgumentException('This is not an Academic Setup export (unknown or missing "format").');
        }

        $stats = [];
        $this->problems = [];

        DB::transaction(function () use ($data, $overwrite, &$stats) {
            foreach (self::SIMPLE as $key => [$model, $extra]) {
                foreach ($data[$key] ?? [] as $order => $row) {
                    $this->apply($stats, $key, $model::query(), $this->attributes($row, $extra, $order), $overwrite);
                }
            }

            foreach ($data['majors'] ?? [] as $order => $row) {
                $faculty = $this->resolve(Faculty::class, $row['faculty'] ?? null);
                if (! $faculty) {
                    $stats['majors'] ??= ['created' => 0, 'updated' => 0, 'skipped' => 0];
                    $stats['majors']['skipped']++;
                    $this->problems[] = ['majors', $row['name_en'] ?? '', 'Faculty "'.($row['faculty'] ?? '').'" not found; major skipped.'];

                    continue;
                }
                $attributes = [...$this->attributes($row, [], $order), 'faculty_id' => $faculty->id];
                // The same major name can exist under two faculties, so name matching stays inside the faculty.
                $this->apply($stats, 'majors', Major::query(), $attributes, $overwrite, ['faculty_id' => $faculty->id]);
            }

            foreach ($data['class_groups'] ?? [] as $order => $row) {
                $attributes = [
                    ...$this->attributes($row, ['year_level'], $order),
                    'major_id' => $this->link('class_groups', $row, 'major', Major::class),
                    'shift_id' => $this->link('class_groups', $row, 'shift', Shift::class),
                    'campus_id' => $this->link('class_groups', $row, 'campus', Campus::class),
                ];
                $this->apply($stats, 'class_groups', ClassGroup::query(), $attributes, $overwrite);
            }

            $types = array_keys(config('students.option_types'));
            foreach ($data['options'] ?? [] as $type => $rows) {
                if (! in_array($type, $types, true)) {
                    continue; // a list this version of the system does not know
                }
                foreach ($rows as $order => $row) {
                    if (empty($row['code'])) {
                        continue; // records store option codes, so an option without one is unusable
                    }
                    $attributes = [...$this->attributes($row, [], $order), 'type' => $type];
                    $this->apply($stats, 'options', LookupOption::query(), $attributes, $overwrite, ['type' => $type]);
                }
            }

            // Only one academic year may be current: keep the one the file marks, if any.
            $current = collect($data['academic_years'] ?? [])->firstWhere('is_current', true);
            if ($current && ($year = $this->resolve(AcademicYear::class, $this->ref((object) $current)))) {
                if ($year->is_current) {
                    AcademicYear::whereKeyNot($year->id)->where('is_current', true)->update(['is_current' => false]);
                }
            }

            // Last: a foundation list points at batches and majors created above.
            $courseLists = new CourseListsTransfer;
            $courseLists->import($data, $overwrite);
            $stats += $courseLists->stats;
            array_push($this->problems, ...$courseLists->problems);
        });

        return $stats;
    }

    private function row(LookupModel $model, array $extra = []): array
    {
        $row = [
            'code' => $model->code,
            'name_en' => $model->name_en,
            'name_kh' => $model->name_kh,
            'is_active' => (bool) $model->is_active,
            'sort_order' => (int) $model->sort_order,
        ];
        foreach ($extra as $column) {
            $value = $model->{$column};
            $row[$column] = $value instanceof \DateTimeInterface ? $value->format('Y-m-d') : $value;
        }

        return $row;
    }

    /** How other rows point at this one: its code, else its English name. */
    private function ref(?object $model): ?string
    {
        if (! $model) {
            return null;
        }

        return ($model->code ?? null) ?: ($model->name_en ?? null);
    }

    private function attributes(array $row, array $extra, int $order): array
    {
        if (empty($row['name_en'])) {
            throw new InvalidArgumentException('A row without "name_en" cannot be imported: '.json_encode($row, JSON_UNESCAPED_UNICODE));
        }

        $attributes = [
            'code' => ($row['code'] ?? null) ?: null,
            'name_en' => $row['name_en'],
            'name_kh' => $row['name_kh'] ?? null,
            'is_active' => (bool) ($row['is_active'] ?? true),
            'sort_order' => (int) ($row['sort_order'] ?? $order),
        ];
        foreach ($extra as $column) {
            $value = $row[$column] ?? null;
            if ($value === null && ! empty($row[self::YEAR_FROM_DATE[$column] ?? ''])) {
                $value = (int) substr((string) $row[self::YEAR_FROM_DATE[$column]], 0, 4);
            }
            if ($column === 'kind') {
                $value = $value ?: 'province'; // a sheet without the Kind column
            }
            $attributes[$column] = in_array($column, self::DATE_COLUMNS, true) && $value ? substr((string) $value, 0, 10) : $value;
        }

        return $attributes;
    }

    /** Find by code first, then by English name (within $scope), and create or update. */
    private function apply(array &$stats, string $key, $query, array $attributes, bool $overwrite, array $scope = []): void
    {
        $stats[$key] ??= ['created' => 0, 'updated' => 0, 'skipped' => 0];

        $existing = null;
        if ($attributes['code']) {
            $existing = (clone $query)->where($scope)->where('code', $attributes['code'])->first();
        }
        $existing ??= (clone $query)->where($scope)->where('name_en', $attributes['name_en'])->first();

        if (! $existing) {
            $query->create($attributes);
            $stats[$key]['created']++;

            return;
        }

        if (! $overwrite) {
            $stats[$key]['skipped']++;

            return;
        }

        if ($existing instanceof LookupOption) {
            unset($attributes['code']); // option codes are stored on student records and never change
        } elseif (! $attributes['code']) {
            unset($attributes['code']); // don't wipe a local code the file doesn't know about
        }

        $existing->fill($attributes);
        if ($existing->isDirty()) {
            $existing->save();
            $stats[$key]['updated']++;
        } else {
            $stats[$key]['skipped']++;
        }
    }

    /** Id of the row $row[$field] points at; a reference that matches nothing is reported and left blank. */
    private function link(string $list, array $row, string $field, string $model): ?int
    {
        $ref = $row[$field] ?? null;
        $found = $this->resolve($model, $ref);
        if (! $found && $ref !== null && $ref !== '') {
            $this->problems[] = [$list, $row['name_en'] ?? '', ucfirst($field)." \"{$ref}\" not found; left blank."];
        }

        return $found?->id;
    }

    /** @param class-string<LookupModel> $model */
    private function resolve(string $model, ?string $ref): ?LookupModel
    {
        if ($ref === null || $ref === '') {
            return null;
        }

        return $model::query()->where('code', $ref)->first() ?? $model::query()->where('name_en', $ref)->first();
    }
}
