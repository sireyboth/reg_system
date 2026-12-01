<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Resources\StudentScholarshipResource;
use App\Models\Student;
use App\Models\StudentScholarship;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

class StudentScholarshipController extends Controller
{
    public function store(Request $request, Student $student): JsonResponse
    {
        $scholarship = $student->scholarships()->create($this->validated($request));

        return (new StudentScholarshipResource($scholarship))->response()->setStatusCode(201);
    }

    public function update(Request $request, Student $student, StudentScholarship $scholarship): StudentScholarshipResource
    {
        $scholarship->update($this->validated($request));

        return new StudentScholarshipResource($scholarship);
    }

    public function destroy(Student $student, StudentScholarship $scholarship): JsonResponse
    {
        $scholarship->delete();

        return response()->json(['message' => 'Scholarship deleted.']);
    }

    private function validated(Request $request): array
    {
        return $request->validate([
            'source' => ['required', Rule::in(array_keys(config('students.scholarship_sources')))],
            'discount' => ['nullable', 'string', 'max:30'],
            'scholarship_type' => ['nullable', 'string', 'max:100'],
            'given_by' => ['nullable', 'string', 'max:255'],
            'is_approved' => ['sometimes', 'boolean'],
            'year_level' => ['nullable', 'integer', 'between:1,'.config('students.max_year_level')],
            'semester' => ['nullable', 'integer', 'between:1,'.config('students.semesters_per_year')],
            'approved_at' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:255'],
        ]);
    }
}
