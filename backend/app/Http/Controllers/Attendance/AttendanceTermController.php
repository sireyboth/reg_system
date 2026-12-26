<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AttendanceTerm;
use App\Services\Attendance\AcademicCalendar;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** The academic calendar of the Registrar's Office: the dates of each semester. */
class AttendanceTermController extends Controller
{
    public function index(): JsonResponse
    {
        $terms = AttendanceTerm::query()->with('academicYear')->withCount('classes')
            ->orderByDesc('starts_on')->orderBy('semester')->orderBy('year_level')->get();

        return response()->json(['data' => $terms->map(fn (AttendanceTerm $t) => [
            ...$t->only(['id', 'academic_year_id', 'batch_id', 'study', 'intake', 'semester', 'year_level', 'classes_count']),
            'academic_year' => $t->academicYear?->name_en,
            ...$t->dates(),
        ])->all()]);
    }

    public function store(Request $request, AcademicCalendar $calendar): JsonResponse
    {
        $key = $request->validate([
            'academic_year_id' => ['required', 'integer', Rule::exists('academic_years', 'id')],
            'year_level' => ['required', 'integer', 'between:0,'.config('students.max_year_level')],
            'semester' => ['required', 'integer', 'between:1,'.config('students.semesters_per_year'),
                Rule::unique('attendance_terms')->where('academic_year_id', $request->input('academic_year_id'))->where('year_level', $request->input('year_level'))->where('batch_id', 0)],
        ], ['semester.unique' => 'The calendar already has this semester. Edit it instead.']);
        $calendar->save(new AttendanceTerm, [...$key, ...$this->dates($request)]);

        return $this->index()->setStatusCode(201);
    }

    /** Only the dates change: classes that follow the calendar get the new ones. */
    public function update(Request $request, AttendanceTerm $term, AcademicCalendar $calendar): JsonResponse
    {
        $this->typedByHand($term);
        $calendar->save($term, $this->dates($request));

        return $this->index();
    }

    /** Classes keep the dates they have. */
    public function destroy(AttendanceTerm $term): JsonResponse
    {
        $this->typedByHand($term);
        $term->delete();

        return $this->index();
    }

    /** A batch's dates come from the calendar's events; change them there. */
    private function typedByHand(AttendanceTerm $term): void
    {
        abort_if($term->batch_id > 0, 422, 'These dates come from the Academic Calendar. Change them there.');
    }

    private function dates(Request $request): array
    {
        $data = $request->validate([
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after:starts_on'],
            'makeup_starts_on' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:ends_on', 'required_with:makeup_ends_on'],
            'makeup_ends_on' => ['nullable', 'date_format:Y-m-d', 'after_or_equal:makeup_starts_on', 'required_with:makeup_starts_on'],
        ]);

        return [...array_fill_keys(AttendanceTerm::DATES, null), ...$data, 'updated_by' => $request->user()->id];
    }
}
