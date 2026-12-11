<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\Students\StudentPhotos;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Storage;
use Illuminate\Validation\ValidationException;

/**
 * Student ID card portal: the student signs in with their student ID and the shared portal password
 * (config students.portal_password, "123" by default). There are no accounts: the ID is matched
 * against the student list. Every request sends both again; nothing is kept on the server.
 *
 *  - The password is the same for everyone, so anyone who knows an ID can still open that card and
 *    replace its photo. Staff should check photos before printing;
 *  - only what is printed on the card is returned (IdCardResource), never other personal data;
 *  - every endpoint is rate limited per IP (routes/api.php).
 */
class PublicPhotoController extends Controller
{
    /** 2 MB, JPG or PNG. Also used by the staff upload on the ID cards screen. */
    public const PHOTO_RULES = ['required', 'file', 'mimes:jpg,jpeg,png', 'max:2048', 'dimensions:min_width=200,min_height=200'];

    /** Sign in: returns the card so the student can check it. */
    public function login(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->summary($this->signedInStudent($request))]);
    }

    /** Store the photo. */
    public function upload(Request $request, StudentPhotos $photos): JsonResponse
    {
        $student = $this->signedInStudent($request);
        $request->validate(['photo' => self::PHOTO_RULES]);

        $photos->store($student, $request->file('photo'));

        return response()->json(['message' => 'Your photo was uploaded.', 'data' => $this->summary($student->refresh())]);
    }

    /**
     * The photo as a data URL, so the browser may draw it when it saves the card as an image
     * (/storage files carry no CORS headers). At most 2 MB, so JSON is fine.
     */
    public function photo(Request $request): JsonResponse
    {
        $student = $this->signedInStudent($request);
        $disk = Storage::disk(StudentPhotos::DISK);
        abort_unless($student->photo_path && $disk->exists($student->photo_path), 404, 'You have not uploaded a photo yet.');

        $mime = str_ends_with($student->photo_path, '.png') ? 'image/png' : 'image/jpeg';

        return response()->json(['data' => 'data:'.$mime.';base64,'.base64_encode($disk->get($student->photo_path))]);
    }

    /** Only what is printed on the ID card. */
    private function summary(Student $student): array
    {
        return (new IdCardResource($student->load(Student::ID_CARD_RELATIONS)))->resolve();
    }

    private function signedInStudent(Request $request): Student
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'password' => ['required', 'string', 'max:100'],
        ]);

        // The most recent registration of this ID.
        $student = Student::query()
            ->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])
            ->orderByDesc('id')
            ->first();

        // One message for both cases, so the form does not tell which IDs exist.
        if (! $student || ! hash_equals((string) config('students.portal_password'), $data['password'])) {
            throw ValidationException::withMessages([
                'student_code' => 'Student ID or password is incorrect.',
            ]);
        }

        return $student;
    }
}
