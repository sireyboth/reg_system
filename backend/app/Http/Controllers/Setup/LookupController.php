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
use App\Models\LookupOption;
use App\Models\Major;
use App\Models\Province;
use App\Models\Shift;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Every dropdown the student form and filters need, in one request. Active values only. */
class LookupController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        // A user limited to some campuses only gets those campuses (and their class groups) to pick from.
        $campusIds = $request->user()->campusIds();
        $base = ['id', 'code', 'name_en', 'name_kh'];
        $list = fn (string $model, array $extra = []) => $model::query()->active()->ordered()->get([...$base, ...$extra]);

        // Fixed lists from config/students.php, as [{value, en, kh}].
        $fixed = fn (string $key) => collect(config("students.{$key}"))
            ->map(fn ($labels, $value) => ['value' => $value, 'en' => $labels['en'], 'kh' => $labels['kh']])->values();

        return response()->json([
            'campuses' => $campusIds === null ? $list(Campus::class) : $list(Campus::class)->whereIn('id', $campusIds)->values(),
            'faculties' => $list(Faculty::class),
            'majors' => $list(Major::class, ['faculty_id']),
            'degree_types' => $list(DegreeType::class, ['duration_years']),
            'shifts' => $list(Shift::class),
            // display_en / display_kh come from Province (the one display rule); the forms only show them.
            'provinces' => $list(Province::class, ['kind']),
            'batches' => $list(Batch::class, ['start_year']),
            'intakes' => $list(Intake::class),
            'academic_years' => $list(AcademicYear::class, ['is_current']),
            'class_groups' => $campusIds === null
                ? $list(ClassGroup::class, ['major_id', 'shift_id', 'campus_id', 'year_level'])
                : $list(ClassGroup::class, ['major_id', 'shift_id', 'campus_id', 'year_level'])->whereIn('campus_id', $campusIds)->values(),
            // Status, semester status, Absent, PAID From ACC: {type: [options]} (every type present).
            'options' => $this->options(),

            'genders' => $fixed('genders'),
            'marital_statuses' => $fixed('marital_statuses'),
            'high_school_tracks' => $fixed('high_school_tracks'),
            'exam_results' => $fixed('exam_results'),
            'exam_grades' => config('students.exam_grades'),
            'scholarship_sources' => $fixed('scholarship_sources'),
            'option_types' => collect(config('students.option_types'))
                ->map(fn ($d, $value) => ['value' => $value, 'en' => $d['en'], 'kh' => $d['kh']])->values(),
            'max_year_level' => config('students.max_year_level'),
            'semesters_per_year' => config('students.semesters_per_year'),
        ]);
    }

    private function options(): array
    {
        $byType = LookupOption::query()->active()->ordered()->get(['id', 'type', 'code', 'name_en', 'name_kh', 'is_one_time'])->groupBy('type');

        return collect(config('students.option_types'))
            ->map(fn ($definition, $type) => $byType->get($type, collect())->values())
            ->all();
    }
}
