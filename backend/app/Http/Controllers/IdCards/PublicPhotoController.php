<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\Students\StudentPhotos;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Public page where a student uploads their own ID card photo. No login, so:
 *  - the student searches by student ID only (by request). Anyone who knows or guesses an ID can
 *    see that card's fields and replace its photo, so staff should check photos before printing;
 *  - only what is printed on the card is returned (IdCardResource), never other personal data;
 *  - both endpoints are rate limited per IP (routes/api.php).
 */
class PublicPhotoController extends Controller
{
    public const PHOTO_RULES = ['required', 'file', 'mimes:jpg,jpeg,png', 'max:5120', 'dimensions:min_width=200,min_height=200'];

    /** Step 1: "is this me?" Searches by student ID. */
    public function lookup(Request $request): JsonResponse
    {
        $student = $this->verifiedStudent($request);

        return response()->json(['data' => $this->summary($student)]);
    }

    /** Step 2: store the photo. */
    public function upload(Request $request, StudentPhotos $photos): JsonResponse
    {
        $student = $this->verifiedStudent($request);
        $request->validate(['photo' => self::PHOTO_RULES]);

        $photos->store($student, $request->file('photo'));

        return response()->json(['message' => 'Your photo was uploaded.', 'data' => $this->summary($student->refresh())]);
    }

    /** Only what is printed on the ID card, so the student can check it before it is printed. */
    private function summary(Student $student): array
    {
        return (new IdCardResource($student->load(Student::ID_CARD_RELATIONS)))->resolve();
    }

    private function verifiedStudent(Request $request): Student
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
        ]);

        // The most recent registration of this ID.
        $student = Student::query()
            ->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])
            ->orderByDesc('id')
            ->first();

        if (! $student) {
            throw ValidationException::withMessages([
                'student_code' => 'We could not find a student with this ID. Check it and try again.',
            ]);
        }

        return $student;
    }
}
