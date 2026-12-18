<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Resources\StudentBriefResource;
use App\Models\Student;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/**
 * "Type to find a student" box on the Retake & Add Subject and Student's Problem pages.
 * Returns only name, ID, major and batch, so those pages don't need the students.view permission.
 */
class StudentPickerController extends Controller
{
    public function index(Request $request): AnonymousResourceCollection
    {
        $data = $request->validate(['search' => ['required', 'string', 'min:2', 'max:100']]);

        $students = Student::query()
            ->filter(['search' => trim($data['search'])])
            ->with(['major:id,name_en', 'batch:id,code,name_en'])
            ->orderBy('student_code')
            ->limit(20)
            ->get();

        return StudentBriefResource::collection($students);
    }
}
