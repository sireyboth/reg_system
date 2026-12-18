<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Resources\StudentTermRecordResource;
use App\Models\Student;
use App\Models\StudentTermRecord;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * A student's semester-by-semester history (Y1S1, Y1S2 ...). Adding a record moves the student
 * to that semester; the student's current year / semester / group follow the latest record.
 */
class StudentTermRecordController extends Controller
{
    public function index(Student $student)
    {
        return StudentTermRecordResource::collection($student->termRecords()->with('academicYear', 'classGroup')->get());
    }

    public function store(Request $request, Student $student): JsonResponse
    {
        $data = $this->validated($request, $student);

        $record = $student->termRecords()->create([...$data, 'created_by' => $request->user()->id]);

        return (new StudentTermRecordResource($record->load('academicYear', 'classGroup')))
            ->response()->setStatusCode(201);
    }

    public function update(Request $request, Student $student, StudentTermRecord $termRecord): StudentTermRecordResource
    {
        $data = $this->validated($request, $student, $termRecord);

        $termRecord->update($data);

        return new StudentTermRecordResource($termRecord->load('academicYear', 'classGroup'));
    }

    public function destroy(Student $student, StudentTermRecord $termRecord): JsonResponse
    {
        $termRecord->delete();

        return response()->json(['message' => 'Semester record deleted.']);
    }

    private function validated(Request $request, Student $student, ?StudentTermRecord $record = null): array
    {
        $data = $request->validate([
            'year_level' => ['required', 'integer', 'between:1,'.config('students.max_year_level')],
            'semester' => ['required', 'integer', 'between:1,'.config('students.semesters_per_year')],
            'academic_year_id' => ['nullable', 'integer', 'exists:academic_years,id'],
            'class_group_id' => ['nullable', 'integer', 'exists:class_groups,id'],
            'status' => ['required', 'string', Rule::exists('lookup_options', 'code')->where('type', 'term_status')],
            'is_paid' => ['sometimes', 'boolean'],
            'registered_at' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:255'],
        ]);

        // One record per semester of an academic year. Without an academic year, one record per
        // year level + semester (a repeated semester needs its academic year to tell them apart).
        $duplicate = $student->termRecords()->reorder()
            ->when($record, fn ($q) => $q->whereKeyNot($record->id))
            ->where('semester', $data['semester'])
            ->when(
                $data['academic_year_id'] ?? null,
                fn ($q, $yearId) => $q->where('academic_year_id', $yearId),
                fn ($q) => $q->whereNull('academic_year_id')->where('year_level', $data['year_level']),
            )
            ->exists();

        if ($duplicate) {
            throw ValidationException::withMessages([
                'semester' => ['This student already has a record for that semester.'],
            ]);
        }

        return $data;
    }
}
