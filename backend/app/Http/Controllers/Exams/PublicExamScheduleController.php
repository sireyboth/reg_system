<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Models\Exam\ExamPeriod;
use App\Services\Exams\StudentExamSchedule;
use Illuminate\Contracts\Encryption\DecryptException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Crypt;
use Illuminate\Validation\ValidationException;

/**
 * Public "find my exam" page: a student types their student ID (or their name, then picks themselves
 * from a short list) and sees every subject with its day, time, room and seat (table) number. No login, so:
 *  - only the timetable, the student's name, major and batch are returned (no phone, no payments);
 *  - a name search never reveals the full student ID (it is the student portals' sign-in name);
 *  - only locked / closed periods are shown (see StudentExamSchedule);
 *  - the endpoints are rate limited per IP (routes/api.php).
 *
 * Two links:
 *  - /exam-schedule/{public_code}: one period (each term gets its own link, copied on the period screen);
 *  - /exam-schedule: every recent published period, as a fallback for students without the term link.
 */
class PublicExamScheduleController extends Controller
{
    use SpeaksStudentLanguage;

    /** How long a name-search pick stays valid. Long enough to read the list, short enough not to be shared. */
    private const KEY_MINUTES = 30;

    /** Header of a per-term link: which exam this is, and whether its schedule is out yet. */
    public function period(string $code): JsonResponse
    {
        $period = $this->periodByCode($code);

        return response()->json(['data' => [
            'title' => $period->title,
            'term_title' => $period->term_title,
            'campus' => $period->campus?->name_en,
            'start_date' => $period->start_date->toDateString(),
            'end_date' => $period->end_date->toDateString(),
            'published' => $period->isPublished(),
        ]]);
    }

    /**
     * POST /lookup  student_code (typed by the student), or key (a match picked from searchName).
     * A key opens the same timetable with the student ID masked: whoever typed the name may not be that student.
     */
    public function lookup(Request $request, StudentExamSchedule $schedule): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required_without:key', 'nullable', 'string', 'max:30'],
            'key' => ['required_without:student_code', 'nullable', 'string', 'max:1000'],
            'period' => ['nullable', 'string', 'max:16'],
        ]);

        $period = isset($data['period']) ? $this->periodByCode($data['period']) : null;
        $this->ensurePublished($request, $period);

        $fromName = empty($data['student_code']);
        $code = $fromName ? $this->openKey($request, $data['key'], $period) : $data['student_code'];
        $result = $schedule->forStudentCode($code, $period);

        if (! $result) {
            throw ValidationException::withMessages([
                'student_code' => $period
                    ? $this->say(
                        $request,
                        'This ID is not in this exam. Check the ID, or contact the Registrar\'s Office.',
                        'អត្តលេខនេះមិនមានក្នុងការប្រឡងនេះទេ។ សូមពិនិត្យអត្តលេខម្តងទៀត ឬទាក់ទងការិយាល័យសិក្សា។',
                    )
                    : $this->say(
                        $request,
                        'No published exam schedule was found for this ID. Check the ID, or contact the Registrar\'s Office.',
                        'រកមិនឃើញកាលវិភាគប្រឡងសម្រាប់អត្តលេខនេះទេ។ សូមពិនិត្យអត្តលេខម្តងទៀត ឬទាក់ទងការិយាល័យសិក្សា។',
                    ),
            ]);
        }

        if ($fromName) {
            $result['student_code'] = StudentExamSchedule::maskCode($result['student_code']);
        }

        return response()->json(['data' => $result]);
    }

    /**
     * POST /search-name  name, period. Students who forgot their ID find themselves by name and pick
     * their row. Only a masked ID goes out; each match's real ID is sealed in a short-lived key that
     * only this server can open (see lookup).
     */
    public function searchName(Request $request, StudentExamSchedule $schedule): JsonResponse
    {
        $data = $request->validate([
            'name' => ['required', 'string', 'max:80'],
            'period' => ['nullable', 'string', 'max:16'],
        ]);

        $period = isset($data['period']) ? $this->periodByCode($data['period']) : null;
        $this->ensurePublished($request, $period, field: 'name');

        // At least 3 letters: one or two letters would match almost everyone.
        if (mb_strlen(preg_replace('/[\s\x{200B}-\x{200D}\x{FEFF}]/u', '', $data['name'])) < 3) {
            throw ValidationException::withMessages(['name' => $this->say(
                $request,
                'Type at least 3 letters of your name.',
                'សូមវាយឈ្មោះរបស់អ្នកយ៉ាងហោចណាស់ ៣ តួអក្សរ។',
            )]);
        }

        $found = $schedule->searchByName($data['name'], $period);

        if ($found['too_many']) {
            throw ValidationException::withMessages(['name' => $this->say(
                $request,
                'Many students have this name. Type your full name as it is on your student card.',
                'មាននិស្សិតច្រើនមានឈ្មោះនេះ។ សូមវាយឈ្មោះពេញរបស់អ្នក ដូចនៅលើកាតនិស្សិត។',
            )]);
        }
        if ($found['matches'] === []) {
            throw ValidationException::withMessages(['name' => $this->say(
                $request,
                'No student with this name was found. Check the spelling, try your name in English or Khmer, or search by student ID.',
                'រកមិនឃើញនិស្សិតដែលមានឈ្មោះនេះទេ។ សូមពិនិត្យអក្ខរាវិរុទ្ធ សាកល្បងឈ្មោះជាភាសាអង់គ្លេស ឬខ្មែរ ឬស្វែងរកតាមអត្តលេខ។',
            )]);
        }

        $expires = now()->addMinutes(self::KEY_MINUTES)->getTimestamp();

        return response()->json(['data' => array_map(fn (array $m) => [
            'key' => Crypt::encryptString(json_encode(['c' => $m['student_code'], 'p' => $period?->id, 'e' => $expires])),
            'masked_code' => $m['masked_code'],
            'full_name' => $m['full_name'],
            'major' => $m['major'],
            'batch' => $m['batch'],
        ], $found['matches'])]);
    }

    /** The student ID sealed in a searchName key, if the key is ours, not expired and for this page's period. */
    private function openKey(Request $request, string $key, ?ExamPeriod $period): string
    {
        try {
            $data = json_decode(Crypt::decryptString($key), true);
        } catch (DecryptException) {
            $data = null;
        }

        if (! is_array($data) || ! is_string($data['c'] ?? null) || ($data['e'] ?? 0) < now()->getTimestamp()
            || ($data['p'] ?? null) !== $period?->id) {
            throw ValidationException::withMessages(['name' => $this->say(
                $request,
                'This search has expired. Please search for your name again.',
                'ការស្វែងរកនេះផុតកំណត់ហើយ។ សូមស្វែងរកឈ្មោះរបស់អ្នកម្តងទៀត។',
            )]);
        }

        return $data['c'];
    }

    private function ensurePublished(Request $request, ?ExamPeriod $period, string $field = 'student_code'): void
    {
        if ($period && ! $period->isPublished()) {
            throw ValidationException::withMessages([
                $field => $this->say(
                    $request,
                    'The schedule for this exam is not published yet. Please check again later.',
                    'កាលវិភាគប្រឡងនេះមិនទាន់ផ្សព្វផ្សាយនៅឡើយទេ។ សូមពិនិត្យម្តងទៀតនៅពេលក្រោយ។',
                ),
            ]);
        }
    }

    private function periodByCode(string $code): ExamPeriod
    {
        $period = ExamPeriod::query()->with('campus')->where('public_code', $code)->first();

        // Exact match in PHP too: MySQL compares case-insensitively and the code is mixed case.
        abort_unless($period && $period->public_code === $code, 404);

        return $period;
    }
}
