<?php

namespace App\Http\Controllers\DigitalDocs;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Http\Resources\PortalRegistrationResource;
use App\Http\Resources\StudentRequestResource;
use App\Models\Student;
use App\Models\StudentPortalAccount;
use App\Models\StudentRequest;
use App\Services\DigitalDocs\StaffAlerts;
use App\Services\DigitalDocs\StudentRequests;
use Carbon\Carbon;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Digital Docs portal (/docs): the student signs in with their student ID and the shared default
 * password (config students.docs_default_password), sends Drop Out / Long Leave requests and follows
 * them in their history.
 *
 * The password is the same for everyone, so anyone who knows a student ID can send a request in that
 * student's name. Staff review every request (and its signed attachment) before approving it.
 *
 * Every route except login needs the student's token (EnsureStudentPortalToken). A student only ever
 * sees registrations and requests of their own student ID.
 */
class StudentPortalController extends Controller
{
    use SpeaksStudentLanguage;

    public function login(Request $request): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'password' => ['required', 'string', 'max:100'],
        ]);
        $code = StudentPortalAccount::normalizeCode($data['student_code']);

        // Every student uses the same default password; the ID must be in the student list.
        $valid = hash_equals((string) config('students.docs_default_password'), $data['password'])
            && Student::query()->whereRaw('lower(student_code) = ?', [$code])->exists();

        // One message for every case, so the form does not tell which IDs exist.
        if (! $valid) {
            throw ValidationException::withMessages([
                'student_code' => $this->say($request, 'Student ID or password is incorrect.', 'អត្តលេខនិស្សិត ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។'),
            ]);
        }

        $account = StudentPortalAccount::firstOrCreate(['student_code' => $code]);
        $account->forceFill(['last_login_at' => now()])->save();

        $token = $account->createToken('digital-docs', ['*'], now()->addHours(config('students.docs_session_hours')));

        return response()->json(['token' => $token->plainTextToken, 'data' => $this->profile($account)]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->profile($this->account($request))]);
    }

    public function logout(Request $request): JsonResponse
    {
        /** @var PersonalAccessToken $token */
        $token = $request->attributes->get('portal_token');
        $token->delete();

        return response()->json(['message' => 'Signed out.']);
    }

    /** The student's request history, newest first. */
    public function requests(Request $request): JsonResponse
    {
        $requests = $this->ownRequests($this->account($request))
            ->with(['student' => fn ($q) => $q->withTrashed()->with(PortalRegistrationResource::RELATIONS)])
            ->latest('id')
            ->limit(100)
            ->get();

        return response()->json(['data' => StudentRequestResource::collection($requests)->resolve($request)]);
    }

    public function store(Request $request, StudentRequests $service, StaffAlerts $alerts): JsonResponse
    {
        $account = $this->account($request);
        $data = $request->validate([
            'type' => ['required', Rule::in(array_keys(StudentRequest::TYPES))],
            'student_id' => ['required', 'integer'],
            // Digits, spaces, dashes and a leading + only: 012 345 678, +855 12 345 678.
            'phone' => ['required', 'string', 'max:30', 'regex:/^\+?[0-9][0-9 \-]{5,}$/'],
            'request_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:'.now()->subYear()->toDateString(), 'before_or_equal:'.now()->addYear()->toDateString()],
            // Long Leave only (ignored for Drop Out): when the student comes back.
            'return_date' => ['exclude_unless:type,long_leave', 'required', 'date_format:Y-m-d'],
            'reason' => ['required', 'string', 'min:5', 'max:2000'],
            'attachment' => StudentRequest::ATTACHMENT_RULES,
            'acknowledged' => ['accepted'],
        ], $this->formMessages($request));

        // A long leave lasts at least StudentRequest::LONG_LEAVE_MIN_DAYS: the return date is that many
        // days or more after the request date. No longest leave.
        if (isset($data['return_date'])) {
            $earliest = Carbon::parse($data['request_date'])->addDays(StudentRequest::LONG_LEAVE_MIN_DAYS);
            if (Carbon::parse($data['return_date'])->lt($earliest)) {
                throw ValidationException::withMessages([
                    'return_date' => $this->say(
                        $request,
                        'The return date must be at least '.StudentRequest::LONG_LEAVE_MIN_DAYS.' days after the request date ('.$earliest->format('j M Y').' or later).',
                        'កាលបរិច្ឆេទត្រឡប់មកវិញត្រូវនៅយ៉ាងហោចណាស់ '.StudentRequest::LONG_LEAVE_MIN_DAYS.' ថ្ងៃក្រោយកាលបរិច្ឆេទស្នើសុំ (ចាប់ពី '.$earliest->format('d/m/Y').')។',
                    ),
                ]);
            }
        }

        // Only one of this student's own registrations, never one picked by guessing an id.
        $student = $account->registrations()->whereKey($data['student_id'])->first();
        if (! $student) {
            throw ValidationException::withMessages([
                'student_id' => $this->say($request, 'Choose one of your registrations.', 'សូមជ្រើសរើសការចុះឈ្មោះមួយរបស់អ្នក។'),
            ]);
        }

        try {
            $saved = $service->submit($account, $student, [
                'type' => $data['type'],
                'phone' => trim($data['phone']),
                'request_date' => $data['request_date'],
                'return_date' => $data['return_date'] ?? null,
                'reason' => trim($data['reason']),
            ], $request->file('attachment'));
        } catch (\RuntimeException) {
            abort(503, $this->say($request, 'Your request could not be saved. Please try again in a moment.', 'មិនអាចរក្សាទុកពាក្យស្នើសុំរបស់អ្នកបានទេ។ សូមព្យាយាមម្តងទៀតបន្តិចទៀត។'));
        }

        if (! $saved) {
            throw ValidationException::withMessages([
                'type' => $this->say(
                    $request,
                    'You already sent this request and it is waiting for the office. You can follow it in your history.',
                    'អ្នកបានផ្ញើពាក្យស្នើសុំនេះរួចហើយ ហើយកំពុងរង់ចាំការិយាល័យពិនិត្យ។ អ្នកអាចតាមដានវានៅក្នុងប្រវត្តិរបស់អ្នក។',
                ),
            ]);
        }

        $alerts->requestSent($saved, $student);
        $saved->load(['student' => fn ($q) => $q->withTrashed()->with(PortalRegistrationResource::RELATIONS)]);

        return response()->json(['data' => (new StudentRequestResource($saved))->resolve($request)], 201);
    }

    /** The student's own attachment, to check what they sent. */
    public function attachment(Request $request, int $id, StudentRequests $service): StreamedResponse
    {
        $studentRequest = $this->ownRequests($this->account($request))->whereKey($id)->first();
        abort_unless($studentRequest, 404, $this->say($request, 'This request was not found.', 'រកមិនឃើញពាក្យស្នើសុំនេះទេ។'));

        return $service->attachmentResponse($studentRequest);
    }

    private function account(Request $request): StudentPortalAccount
    {
        return $request->attributes->get('portal_account');
    }

    /** Requests for any registration of this student ID, deleted registrations included (history). */
    private function ownRequests(StudentPortalAccount $account): Builder
    {
        return StudentRequest::query()->whereIn(
            'student_id',
            Student::withTrashed()->whereRaw('lower(student_code) = ?', [$account->student_code])->select('id'),
        );
    }

    private function profile(StudentPortalAccount $account): array
    {
        $registrations = $account->registrations()->with(PortalRegistrationResource::RELATIONS)->get();

        return [
            'student_code' => $registrations->first()?->student_code ?? $account->student_code,
            'registrations' => PortalRegistrationResource::collection($registrations)->resolve(),
        ];
    }

    private function formMessages(Request $request): array
    {
        $say = fn (string $en, string $km) => $this->say($request, $en, $km);

        return [
            'phone.required' => $say('Enter your phone number.', 'សូមបញ្ចូលលេខទូរស័ព្ទរបស់អ្នក។'),
            'phone.regex' => $say('Enter a valid phone number, e.g. 012 345 678.', 'សូមបញ្ចូលលេខទូរស័ព្ទត្រឹមត្រូវ ឧ. 012 345 678។'),
            'phone.max' => $say('The phone number is too long.', 'លេខទូរស័ព្ទវែងពេក។'),
            'request_date.required' => $say('Choose the request date.', 'សូមជ្រើសរើសកាលបរិច្ឆេទស្នើសុំ។'),
            'request_date.date_format' => $say('Choose the request date.', 'សូមជ្រើសរើសកាលបរិច្ឆេទស្នើសុំ។'),
            'request_date.after_or_equal' => $say('The date must be within one year from today.', 'កាលបរិច្ឆេទត្រូវនៅក្នុងរយៈពេលមួយឆ្នាំពីថ្ងៃនេះ។'),
            'request_date.before_or_equal' => $say('The date must be within one year from today.', 'កាលបរិច្ឆេទត្រូវនៅក្នុងរយៈពេលមួយឆ្នាំពីថ្ងៃនេះ។'),
            'return_date.required' => $say('Choose the date you will come back.', 'សូមជ្រើសរើសកាលបរិច្ឆេទដែលអ្នកនឹងត្រឡប់មកវិញ។'),
            'return_date.date_format' => $say('Choose the date you will come back.', 'សូមជ្រើសរើសកាលបរិច្ឆេទដែលអ្នកនឹងត្រឡប់មកវិញ។'),
            'reason.required' => $say('Write the reason for your request.', 'សូមសរសេរមូលហេតុនៃការស្នើសុំរបស់អ្នក។'),
            'reason.min' => $say('Please explain the reason a little more.', 'សូមពន្យល់មូលហេតុឱ្យបានច្បាស់បន្តិចទៀត។'),
            'reason.max' => $say('The reason is too long (2000 characters at most).', 'មូលហេតុវែងពេក (យ៉ាងច្រើន 2000 តួអក្សរ)។'),
            'attachment.required' => $say('Attach your signed document.', 'សូមភ្ជាប់ឯកសារដែលបានចុះហត្ថលេខា។'),
            'attachment.file' => $say('Attach your signed document.', 'សូមភ្ជាប់ឯកសារដែលបានចុះហត្ថលេខា។'),
            'attachment.uploaded' => $say('The file did not finish uploading. Please try again.', 'ឯកសារបញ្ចូលមិនបានចប់ទេ។ សូមព្យាយាមម្តងទៀត។'),
            'attachment.mimes' => $say('Attach a PDF, JPG or PNG file.', 'សូមភ្ជាប់ឯកសារ PDF, JPG ឬ PNG។'),
            'attachment.mimetypes' => $say('Attach a PDF, JPG or PNG file.', 'សូមភ្ជាប់ឯកសារ PDF, JPG ឬ PNG។'),
            'attachment.max' => $say('The file is larger than 5 MB. Choose a smaller one.', 'ឯកសារធំជាង 5 MB។ សូមជ្រើសរើសឯកសារតូចជាងនេះ។'),
            'acknowledged.accepted' => $say('Please tick the box to confirm.', 'សូមធីកប្រអប់ដើម្បីបញ្ជាក់។'),
        ];
    }
}
