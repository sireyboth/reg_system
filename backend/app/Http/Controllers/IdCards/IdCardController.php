<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Controllers\Students\StudentController;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\Students\StudentPhotos;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;

/** Staff side of ID cards. Routes are guarded by permission:id-cards.* in routes/api.php. */
class IdCardController extends Controller
{
    /** Most cards one print run may contain. */
    private const MAX_CARDS = 500;

    /**
     * Students matching the same filters as the student list (faculty, major, shift, batch, year,
     * search by student ID...). `per_page` up to 500 lets "by academic setup" load a whole class.
     */
    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            ...StudentController::filterRules(),
            'per_page' => ['nullable', 'integer', 'min:1', 'max:'.self::MAX_CARDS],
            'has_photo' => ['nullable', 'boolean'],
        ]);

        $students = Student::query()
            ->with(Student::ID_CARD_RELATIONS)
            ->filter($filters)
            ->when($request->has('has_photo') && $request->filled('has_photo'), fn ($q) => $request->boolean('has_photo')
                ? $q->whereNotNull('photo_path')
                : $q->whereNull('photo_path'))
            ->orderBy('student_code')->orderBy('id')
            ->paginate($filters['per_page'] ?? 20);

        return IdCardResource::collection($students);
    }

    public function show(Student $student): IdCardResource
    {
        return new IdCardResource($student->load(Student::ID_CARD_RELATIONS));
    }

    public function uploadPhoto(Request $request, Student $student, StudentPhotos $photos): IdCardResource
    {
        $request->validate(['photo' => PublicPhotoController::PHOTO_RULES]);
        $photos->store($student, $request->file('photo'));

        return new IdCardResource($student->refresh()->load(Student::ID_CARD_RELATIONS));
    }

    public function deletePhoto(Student $student, StudentPhotos $photos): JsonResponse
    {
        $photos->remove($student);

        return response()->json(['message' => 'Photo removed.']);
    }
}
