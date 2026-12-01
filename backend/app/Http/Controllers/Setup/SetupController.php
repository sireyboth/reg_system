<?php

namespace App\Http\Controllers\Setup;

use App\Http\Controllers\Controller;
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
use App\Models\Shift;
use App\Services\Setup\AcademicSetupTransfer;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Response;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;

/**
 * One controller for every Academic Setup list: /api/setup/{type}.
 * Each type shares code / name_en / name_kh / is_active / sort_order plus its own extra fields.
 */
class SetupController extends Controller
{
    /** URL type => model class. */
    private const TYPES = [
        'campuses' => Campus::class,
        'faculties' => Faculty::class,
        'majors' => Major::class,
        'degree-types' => DegreeType::class,
        'shifts' => Shift::class,
        'batches' => Batch::class,
        'intakes' => Intake::class,
        'academic-years' => AcademicYear::class,
        'class-groups' => ClassGroup::class,
        'options' => LookupOption::class,
    ];

    public function index(Request $request, string $type): JsonResponse
    {
        $model = $this->model($type);
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'option_type' => ['nullable', 'string', 'max:40'],
            'faculty_id' => ['nullable', 'integer'],
        ]);

        $items = $model::query()
            ->when($filters['search'] ?? null, fn ($q, $s) => $q->where(fn ($q) => $q
                ->where('name_en', 'like', "%{$s}%")->orWhere('name_kh', 'like', "%{$s}%")->orWhere('code', 'like', "%{$s}%")))
            ->when($type === 'options' && ! empty($filters['option_type']), fn ($q) => $q->where('type', $filters['option_type']))
            ->when($type === 'majors' && ! empty($filters['faculty_id']), fn ($q) => $q->where('faculty_id', $filters['faculty_id']))
            ->ordered()
            ->get();

        return response()->json(['data' => $items]);
    }

    /** Every list in one JSON download, loadable with `php artisan setup:import --path=...`. */
    public function export(AcademicSetupTransfer $transfer): Response
    {
        return response($transfer->exportJson(), 200, [
            'Content-Type' => 'application/json; charset=UTF-8',
            'Content-Disposition' => 'attachment; filename="academic-setup-'.now()->format('Y-m-d').'.json"',
        ]);
    }

    public function store(Request $request, string $type): JsonResponse
    {
        $model = $this->model($type);
        $data = $request->validate($this->rules($type, $request));

        $item = DB::transaction(function () use ($model, $data) {
            $item = $model::create($data);
            $this->keepSingleCurrentYear($item);

            return $item;
        });

        return response()->json(['data' => $item->fresh()], 201);
    }

    public function update(Request $request, string $type, int $id): JsonResponse
    {
        $item = $this->model($type)::findOrFail($id);
        $data = $request->validate($this->rules($type, $request, $item));

        // An option's code (and list) is stored on student records, so it never changes.
        if ($item instanceof LookupOption) {
            unset($data['code'], $data['type']);
        }

        DB::transaction(function () use ($item, $data) {
            $item->update($data);
            $this->keepSingleCurrentYear($item);
        });

        return response()->json(['data' => $item->fresh()]);
    }

    public function destroy(string $type, int $id): JsonResponse
    {
        $item = $this->model($type)::findOrFail($id);

        if ($item instanceof LookupOption && $this->optionInUse($item)) {
            abort(422, 'This option is used by students and cannot be deleted. Mark it inactive instead.');
        }

        try {
            $item->delete();
        } catch (QueryException) {
            // Foreign keys stop deleting a value that students or other records still use.
            abort(422, 'This item is in use and cannot be deleted. Mark it inactive instead.');
        }

        return response()->json(['message' => 'Deleted.']);
    }

    /** @return class-string<LookupModel> */
    private function model(string $type): string
    {
        abort_unless(isset(self::TYPES[$type]), 404, 'Unknown setup list.');

        return self::TYPES[$type];
    }

    private function rules(string $type, Request $request, ?LookupModel $item = null): array
    {
        $table = (new (self::TYPES[$type]))->getTable();

        $rules = [
            'code' => ['nullable', 'string', 'max:30', Rule::unique($table, 'code')->ignore($item?->id)],
            'name_en' => ['required', 'string', 'max:255'],
            'name_kh' => ['nullable', 'string', 'max:255'],
            'is_active' => ['sometimes', 'boolean'],
            'sort_order' => ['sometimes', 'integer', 'min:0', 'max:65000'],
        ];

        $extra = match ($type) {
            'majors' => ['faculty_id' => ['required', 'integer', 'exists:faculties,id']],
            'degree-types' => ['duration_years' => ['nullable', 'integer', 'between:1,10']],
            'batches' => ['start_year' => ['nullable', 'integer', 'between:1950,2100']],
            'intakes' => ['start_date' => ['nullable', 'date']],
            'academic-years' => [
                'start_date' => ['nullable', 'date'],
                'end_date' => ['nullable', 'date', 'after_or_equal:start_date'],
                'is_current' => ['sometimes', 'boolean'],
            ],
            'class-groups' => [
                'major_id' => ['nullable', 'integer', 'exists:majors,id'],
                'shift_id' => ['nullable', 'integer', 'exists:shifts,id'],
                'campus_id' => ['nullable', 'integer', 'exists:campuses,id'],
                'year_level' => ['nullable', 'integer', 'between:1,'.config('students.max_year_level')],
            ],
            'options' => [
                'type' => ['required', Rule::in(array_keys(config('students.option_types')))],
                // Records store the code, so it is required, unique within its list, and fixed once created.
                'code' => $item
                    ? ['nullable', 'string'] // ignored on update, see update()
                    : ['required', 'string', 'max:30', 'regex:/^[a-z0-9_]+$/',
                        Rule::unique('lookup_options', 'code')->where('type', $request->input('type'))],
                'name_en' => ['required', 'string', 'max:255',
                    Rule::unique('lookup_options', 'name_en')->where('type', $request->input('type'))->ignore($item?->id)],
            ],
            default => [],
        };

        return [...$rules, ...$extra];
    }

    /** Status options are stored as codes (not foreign keys), so check their use by hand. */
    private function optionInUse(LookupOption $option): bool
    {
        return match ($option->type) {
            'student_status' => DB::table('students')->where('status', $option->code)->exists(),
            'term_status' => DB::table('student_term_records')->where('status', $option->code)->exists(),
            default => false, // Absent / PAID are foreign keys: the database refuses the delete.
        };
    }

    /** Only one academic year can be marked as current. */
    private function keepSingleCurrentYear(LookupModel $item): void
    {
        if ($item instanceof AcademicYear && $item->is_current) {
            AcademicYear::whereKeyNot($item->id)->where('is_current', true)->update(['is_current' => false]);
        }
    }
}
