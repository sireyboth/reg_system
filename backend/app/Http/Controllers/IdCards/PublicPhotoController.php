<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\IdCards\PhotoUploadWindow;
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
    use SpeaksStudentLanguage;

    /**
     * 2 MB, JPG or PNG, 200 to 5000 px a side (the portal shrinks photos in the browser first). Also used by
     * the staff upload on the ID cards screen. The upper limit matters as much as the 2 MB: a small PNG can
     * hold a 20000 x 20000 picture that takes over 1 GB to open, crashing the ID cards page and PDF export.
     */
    public const PHOTO_RULES = ['required', 'file', 'mimes:jpg,jpeg,png', 'max:2048', 'dimensions:min_width=200,min_height=200,max_width=5000,max_height=5000'];

    /** Sign in: returns the card so the student can check it. */
    public function login(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->summary($this->signedInStudent($request))]);
    }

    /** Store the photo. */
    public function upload(Request $request, StudentPhotos $photos): JsonResponse
    {
        $student = $this->signedInStudent($request);
        // The registrar closes uploads while cards are being printed (staff can still upload).
        abort_unless(PhotoUploadWindow::isOpen(), 403, $this->say(
            $request,
            'Photo uploads are closed for now. Please contact the Registrar\'s Office.',
            'ការបញ្ចូលរូបថតត្រូវបានបិទជាបណ្តោះអាសន្ន។ សូមទាក់ទងការិយាល័យសិក្សា។',
        ));
        // One photo per wait period (24 hours by default), so a student cannot keep replacing it.
        // 429 with Retry-After: the page shows when they may try again.
        if ($next = PhotoUploadWindow::nextUploadAt($student)) {
            $hours = config('students.portal_photo_wait_hours');
            abort(429, $this->say(
                $request,
                "You already uploaded a photo. You can change it {$hours} hours after your last upload.",
                "អ្នកបានបញ្ចូលរូបថតរួចហើយ។ អ្នកអាចប្តូររូបថតបាន {$hours} ម៉ោង បន្ទាប់ពីការបញ្ចូលចុងក្រោយ។",
            ), ['Retry-After' => max(1, (int) ceil(now()->diffInSeconds($next)))]);
        }
        $request->validate(['photo' => self::PHOTO_RULES], [
            'photo.required' => $this->say($request, 'Please choose a photo.', 'សូមជ្រើសរើសរូបថត។'),
            'photo.file' => $this->say($request, 'Please choose a photo.', 'សូមជ្រើសរើសរូបថត។'),
            'photo.uploaded' => $this->say($request, 'The photo did not finish uploading. Please try again.', 'រូបថតបញ្ចូលមិនបានចប់ទេ។ សូមព្យាយាមម្តងទៀត។'),
            'photo.mimes' => $this->say($request, 'Please choose a JPG or PNG image.', 'សូមជ្រើសរើសរូបភាព JPG ឬ PNG។'),
            'photo.max' => $this->say($request, 'The image is larger than 2 MB. Choose a smaller one.', 'រូបភាពធំជាង 2 MB។ សូមជ្រើសរើសរូបភាពតូចជាងនេះ។'),
            'photo.dimensions' => $this->say($request, 'The photo must be between 200 and 5000 pixels wide and high. Please choose another one.', 'រូបថតត្រូវមានទទឹង និងកម្ពស់ចន្លោះពី 200 ដល់ 5000 ភីកសែល។ សូមជ្រើសរើសរូបថតផ្សេង។'),
        ]);

        abort_unless($photos->store($student, $request->file('photo')), 503, $this->say(
            $request,
            'Your photo could not be saved. Please try again in a moment.',
            'មិនអាចរក្សាទុករូបថតរបស់អ្នកបានទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។',
        ));

        return response()->json(['message' => 'Your photo was uploaded.', 'data' => $this->summary($student->refresh())]);
    }

    /**
     * The photo as a data URL, so the browser may draw it when it saves the card as an image
     * (/storage files carry no CORS headers). At most 2 MB, so JSON is fine.
     */
    public function photo(Request $request): JsonResponse
    {
        $student = $this->signedInStudent($request);
        $disk = StudentPhotos::disk();
        abort_unless($student->photo_path && $disk->exists($student->photo_path), 404, $this->say(
            $request,
            'Your photo was not found. Please upload it again.',
            'រកមិនឃើញរូបថតរបស់អ្នកទេ។ សូមបញ្ចូលរូបថតម្តងទៀត។',
        ));

        $mime = str_ends_with($student->photo_path, '.png') ? 'image/png' : 'image/jpeg';

        return response()->json(['data' => 'data:'.$mime.';base64,'.base64_encode($disk->get($student->photo_path))]);
    }

    /**
     * Only what is printed on the ID card, plus whether the portal takes photos right now, the
     * collection dates (so a closed page can say when it opens) and when this student may upload again.
     */
    private function summary(Student $student): array
    {
        $window = PhotoUploadWindow::state();

        return [
            ...(new IdCardResource($student->load(Student::ID_CARD_RELATIONS)))->resolve(),
            'uploads_open' => $window['accepting_now'],
            'uploads_opens_at' => $window['opens_at'],
            'uploads_closes_at' => $window['closes_at'],
            'next_upload_at' => PhotoUploadWindow::nextUploadAt($student)?->toIso8601String(),
        ];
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
                'student_code' => $this->say(
                    $request,
                    'Student ID or password is incorrect.',
                    'អត្តលេខនិស្សិត ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។',
                ),
            ]);
        }

        return $student;
    }
}
