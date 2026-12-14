<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Models\Exam\ExamPeriod;
use App\Services\Exams\StudentExamSchedule;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;

/**
 * Public "find my exam" page: a student types their student ID and sees every subject with its day,
 * time, room and seat (table) number. No login, so:
 *  - only the timetable, the student's name, major and batch are returned (no phone, no payments);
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

    public function lookup(Request $request, StudentExamSchedule $schedule): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'period' => ['nullable', 'string', 'max:16'],
        ]);

        $period = isset($data['period']) ? $this->periodByCode($data['period']) : null;

        if ($period && ! $period->isPublished()) {
            throw ValidationException::withMessages([
                'student_code' => $this->say(
                    $request,
                    'The schedule for this exam is not published yet. Please check again later.',
                    'កាលវិភាគប្រឡងនេះមិនទាន់ផ្សព្វផ្សាយនៅឡើយទេ។ សូមពិនិត្យម្តងទៀតនៅពេលក្រោយ។',
                ),
            ]);
        }

        $result = $schedule->forStudentCode($data['student_code'], $period);

        if (! $result) {
            throw ValidationException::withMessages([
                'student_code' => $period
                    ? $this->say(
                        $request,
                        'This ID is not in this exam. Check the ID, or contact the registration office.',
                        'អត្តលេខនេះមិនមានក្នុងការប្រឡងនេះទេ។ សូមពិនិត្យអត្តលេខម្តងទៀត ឬទាក់ទងការិយាល័យចុះឈ្មោះ។',
                    )
                    : $this->say(
                        $request,
                        'No published exam schedule was found for this ID. Check the ID, or contact the registration office.',
                        'រកមិនឃើញកាលវិភាគប្រឡងសម្រាប់អត្តលេខនេះទេ។ សូមពិនិត្យអត្តលេខម្តងទៀត ឬទាក់ទងការិយាល័យចុះឈ្មោះ។',
                    ),
            ]);
        }

        return response()->json(['data' => $result]);
    }

    private function periodByCode(string $code): ExamPeriod
    {
        $period = ExamPeriod::query()->with('campus')->where('public_code', $code)->first();

        // Exact match in PHP too: MySQL compares case-insensitively and the code is mixed case.
        abort_unless($period && $period->public_code === $code, 404);

        return $period;
    }
}
