<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\IdCards\CardValidity;
use App\Services\IdCards\PhotoUploadWindow;
use App\Services\IdCards\PortalSignIns;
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
     * 2 MB, JPG or PNG, at least 600 x 800 px (sharp enough to print), at most 5000 px a side. The browser also checks for one sharp face (check-photo.ts). Also used by
     * the staff upload on the ID cards screen. The upper limit matters as much as the 2 MB: a small PNG can
     * hold a 20000 x 20000 picture that takes over 1 GB to open, crashing the ID cards page and PDF export.
     */
    public const PHOTO_RULES = ['required', 'file', 'mimes:jpg,jpeg,png', 'max:2048', 'dimensions:min_width=600,min_height=800,max_width=5000,max_height=5000'];

    /** What each failed rule says, [English, Khmer]. The staff upload shows the English one. */
    public const PHOTO_MESSAGES = [
        'photo.required' => ['Please choose a photo.', 'សូមជ្រើសរើសរូបថត។'],
        'photo.file' => ['Please choose a photo.', 'សូមជ្រើសរើសរូបថត។'],
        'photo.uploaded' => ['The photo did not finish uploading. Please try again.', 'រូបថតបញ្ចូលមិនបានចប់ទេ។ សូមព្យាយាមម្តងទៀត។'],
        'photo.mimes' => ['Please choose a JPG or PNG image.', 'សូមជ្រើសរើសរូបភាព JPG ឬ PNG។'],
        'photo.max' => ['The image is larger than 2 MB. Choose a smaller one.', 'រូបភាពធំជាង 2 MB។ សូមជ្រើសរើសរូបភាពតូចជាងនេះ។'],
        'photo.dimensions' => ['Photo quality is too low or too large. It must be at least 600 x 800 pixels and at most 5000 pixels a side.', 'រូបថតត្រូវមានយ៉ាងតិច 600 x 800 ភីកសែល ហើយមិនលើសពី 5000 ភីកសែល។ សូមជ្រើសរើសរូបថតផ្សេង។'],
    ];

    /**
     * Sign in: returns the card so the student can check it, and a session key for the next requests.
     * With the current session key (a page refresh, or /login handing over to /id-photo) it continues
     * that session; otherwise it counts as a sign-in, at most students.portal_sign_in_limit times
     * (PortalSignIns) until the count resets by itself or an admin allows more.
     */
    public function login(Request $request): JsonResponse
    {
        $student = $this->checkPassword($request);
        $session = $request->input('session');

        if (! PortalSignIns::isCurrent($student, is_string($session) ? $session : null)) {
            if (PortalSignIns::limitReached($student)) {
                $limit = PortalSignIns::limit();
                // The same form as the other times on the page ("30 Dec 2026, 21:05").
                $again = PortalSignIns::resetsAt($student)->timezone('Asia/Phnom_Penh')->format('j M Y, H:i');
                throw ValidationException::withMessages(['student_code' => $this->say(
                    $request,
                    "This student ID has already signed in {$limit} times. You can sign in again after {$again}. If you need it sooner, contact the Registrar's Office.",
                    "អត្តលេខនិស្សិតនេះបានចូលប្រើ {$limit} ដងរួចហើយ។ អ្នកអាចចូលម្តងទៀតបន្ទាប់ពី {$again}។ បើត្រូវការមុននេះ សូមទាក់ទងការិយាល័យសិក្សា។",
                )]);
            }
            $session = PortalSignIns::start($student);
        }

        return response()->json(['data' => $this->summary($student), 'session' => $session]);
    }

    /**
     * The same ID and password, only to open /home: not counted as a sign-in and no session is given, so nobody can use up
     * another student's sign-ins there (registrar, 2026-12-31). Returns the campus alone, for the office's Telegram number.
     */
    public function check(Request $request): JsonResponse
    {
        return response()->json(['data' => ['campus' => $this->checkPassword($request)->campus?->code]]);
    }

    /** Store the photo. */
    public function upload(Request $request, StudentPhotos $photos): JsonResponse
    {
        $student = $this->signedInStudent($request);
        // Only a student who studies this semester (valid card: Active, Re-enrolled, Unpaid...) sends a
        // photo. Retake Subject, Add Subject, Other, dropped out... cannot, not even with a special pass;
        // staff can still upload for them on the ID cards screen.
        abort_unless(CardValidity::isValid($student), 403, $this->notStudying($request));
        // A special pass from an admin lets this one student upload whatever the switch, dates or wait say.
        $pass = PhotoUploadWindow::hasPass($student);
        // The registrar closes uploads while cards are being printed (staff can still upload).
        abort_unless($pass || PhotoUploadWindow::isOpen(), 403, $this->say(
            $request,
            'Photo uploads are closed for now. Please contact the Registrar\'s Office.',
            'ការបញ្ចូលរូបថតត្រូវបានបិទជាបណ្តោះអាសន្ន។ សូមទាក់ទងការិយាល័យសិក្សា។',
        ));
        // One photo per wait period (24 hours by default), so a student cannot keep replacing it.
        // 429 with Retry-After: the page shows when they may try again.
        if (! $pass && ($next = PhotoUploadWindow::nextUploadAt($student))) {
            $hours = config('students.portal_photo_wait_hours');
            abort(429, $this->say(
                $request,
                "You already uploaded a photo. You can change it {$hours} hours after your last upload.",
                "អ្នកបានបញ្ចូលរូបថតរួចហើយ។ អ្នកអាចប្តូររូបថតបាន {$hours} ម៉ោង បន្ទាប់ពីការបញ្ចូលចុងក្រោយ។",
            ), ['Retry-After' => max(1, (int) ceil(now()->diffInSeconds($next)))]);
        }
        $request->validate(['photo' => self::PHOTO_RULES], array_map(fn (array $say) => $this->say($request, ...$say), self::PHOTO_MESSAGES));

        abort_unless($photos->store($student, $request->file('photo')), 503, $this->say(
            $request,
            'Your photo could not be saved. Please try again in a moment.',
            'មិនអាចរក្សាទុករូបថតរបស់អ្នកបានទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។',
        ));
        // The pass is for one photo: used up once it is saved (kept if the upload failed).
        if ($pass) {
            PhotoUploadWindow::setPass($student, null);
        }

        return response()->json(['message' => 'Your photo was uploaded.', 'data' => $this->summary($student->refresh())]);
    }

    /**
     * The photo as a data URL, so the browser may draw it when it saves the card as an image
     * (/storage files carry no CORS headers). At most 2 MB, so JSON is fine.
     *
     * This is what makes "one download per photo" hold on the server: without it the browser cannot
     * build the card image, so once the card was downloaded it is refused until a new photo is uploaded.
     */
    public function photo(Request $request): JsonResponse
    {
        $student = $this->signedInStudent($request);
        abort_if($student->card_downloaded_at, 403, $this->alreadyDownloaded($request));
        $disk = StudentPhotos::disk();
        abort_unless($student->photo_path && $disk->exists($student->photo_path), 404, $this->say(
            $request,
            'Your photo was not found. Please upload it again.',
            'រកមិនឃើញរូបថតរបស់អ្នកទេ។ សូមបញ្ចូលរូបថតម្តងទៀត។',
        ));

        // The disks do not throw ('throw' => false): a failed read returns null, which would be sent as an empty picture.
        $photo = $disk->get($student->photo_path);
        abort_unless($photo, 503, $this->say(
            $request,
            'Your photo is saved, but it could not be loaded. Please try again in a moment.',
            'រូបថតរបស់អ្នកបានរក្សាទុកហើយ ប៉ុន្តែមិនអាចផ្ទុកបានទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។',
        ));
        $mime = str_ends_with($student->photo_path, '.png') ? 'image/png' : 'image/jpeg';

        return response()->json(['data' => 'data:'.$mime.';base64,'.base64_encode($photo)]);
    }

    /**
     * Records that the student saved their card. Called by the portal after the image was saved (not
     * before: a student who closes the phone's share sheet has not downloaded it and keeps their turn).
     * Only the first call counts; a second one for the same photo is refused.
     */
    public function downloaded(Request $request): JsonResponse
    {
        $student = $this->signedInStudent($request);
        abort_unless($student->photo_path, 422, $this->say($request, 'Please upload your photo first.', 'សូមបញ្ចូលរូបថតរបស់អ្នកជាមុនសិន។'));

        // One conditional update, so two taps at once cannot both count as the first download.
        $marked = Student::withTrashed()->where('student_code', $student->student_code)
            ->whereNull('card_downloaded_at')
            ->update(['card_downloaded_at' => now()]);
        abort_unless($marked, 409, $this->alreadyDownloaded($request));

        return response()->json(['data' => $this->summary($student->refresh())]);
    }

    private function notStudying(Request $request): string
    {
        return $this->say(
            $request,
            'Only students who are studying this semester can upload a photo. Please contact the Registrar\'s Office.',
            'មានតែនិស្សិតដែលកំពុងសិក្សាក្នុងឆមាសនេះប៉ុណ្ណោះ ដែលអាចបញ្ចូលរូបថតបាន។ សូមទាក់ទងការិយាល័យសិក្សា។',
        );
    }

    private function alreadyDownloaded(Request $request): string
    {
        return $this->say(
            $request,
            'You already downloaded your card. Upload a new photo to download it again.',
            'អ្នកបានទាញយកកាតរបស់អ្នករួចហើយ។ សូមបញ្ចូលរូបថតថ្មី ដើម្បីទាញយកម្តងទៀត។',
        );
    }

    /**
     * Only what is printed on the ID card, plus whether the portal takes photos right now, the
     * collection dates (so a closed page can say when it opens) and when this student may upload again.
     */
    private function summary(Student $student): array
    {
        $window = PhotoUploadWindow::state();

        $studying = CardValidity::isValid($student);
        $pass = $studying && PhotoUploadWindow::hasPass($student);
        $card = (new IdCardResource($student->load(Student::ID_CARD_RELATIONS)))->resolve();
        unset($card['upload_pass_until'], $card['portal_sign_ins'], $card['printed_at'], $card['exported_at']); // staff-only

        return [
            ...$card,
            // Never for a student who does not study this semester (Retake / Add Subject, Other...).
            'uploads_open' => $studying && ($pass || $window['accepting_now']),
            'can_upload_photo' => $studying,
            // True while an admin's special pass lets this student upload one photo outside the normal rules.
            'special_upload' => $pass,
            'uploads_opens_at' => $window['opens_at'],
            'uploads_closes_at' => $window['closes_at'],
            'next_upload_at' => $pass ? null : PhotoUploadWindow::nextUploadAt($student)?->toIso8601String(),
            // One download per photo: true once this photo's card was saved.
            'card_downloaded' => $student->card_downloaded_at !== null,
        ];
    }

    /**
     * The student of a portal request after sign-in: the ID and password, plus the current session key
     * (so these requests cannot skip the sign-in limit). 401 when the session ended, e.g. because the
     * student signed in again on another phone.
     */
    private function signedInStudent(Request $request): Student
    {
        $student = $this->checkPassword($request);
        $session = $request->input('session');
        abort_unless(PortalSignIns::isCurrent($student, is_string($session) ? $session : null), 401, $this->say(
            $request,
            'Your session has ended (you may have signed in on another device). Please sign in again.',
            'វគ្គរបស់អ្នកបានបញ្ចប់ (អ្នកប្រហែលបានចូលនៅឧបករណ៍ផ្សេង)។ សូមចូលម្តងទៀត។',
        ));

        return $student;
    }

    private function checkPassword(Request $request): Student
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'password' => ['required', 'string', 'max:100'],
            'session' => ['nullable', 'string', 'max:100'],
        ]);

        // The registration (batch / major) in which the student studies this semester; when none is
        // active, the most recent one. One ID may have several: a re-joiner in another batch, another major.
        $registrations = CardValidity::withCurrentStatus(Student::query())
            ->whereRaw('lower(student_code) = ?', [mb_strtolower(trim($data['student_code']))])
            ->orderByDesc('id')
            ->get();
        $student = $registrations->first(fn (Student $s) => CardValidity::isValid($s)) ?? $registrations->first();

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
