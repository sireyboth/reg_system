<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Controller;
use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamDay;
use App\Models\Exam\ExamLecturerPayRate;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamSection;
use App\Services\Exams\ExamReports;
use App\Services\Exams\ExamScheduler;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * Scheduling board, conflict check, lock / unlock, add after lock, attendance, printing lists,
 * the graders roster and the Excel exports.
 */
class ExamScheduleController extends Controller
{
    public function __construct(private ExamScheduler $scheduler, private ExamReports $reports) {}

    public function board(Request $request, ExamPeriod $period): JsonResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;

        return response()->json(['data' => $this->reports->board($period, $dayId)]);
    }

    public function place(Request $request, ExamPeriod $period): JsonResponse
    {
        $data = $request->validate([
            'subject_id' => ['required', 'integer'],
            'lecturer_id' => ['nullable', 'integer'],
            'day_id' => ['required', 'integer'],
            'time_slot_id' => ['required', 'integer'],
            'room_ids' => ['nullable', 'array'],
            'room_ids.*' => ['integer', Rule::exists('exam_rooms', 'id')],
            'registration_ids' => ['nullable', 'array'],
            'registration_ids.*' => ['integer'],
        ]);

        $result = $this->scheduler->place($period, $data['subject_id'], $data['lecturer_id'] ?? null, $data['day_id'],
            $data['time_slot_id'], $data['room_ids'] ?? [], $data['registration_ids'] ?? null, $request->user()->id);

        return response()->json($result);
    }

    /** Places every waiting subject automatically. */
    public function autoSchedule(Request $request, ExamPeriod $period): JsonResponse
    {
        return response()->json($this->scheduler->autoSchedule($period, $request->user()->id));
    }

    public function unassign(ExamPeriod $period, ExamAssignment $assignment): JsonResponse
    {
        abort_unless($assignment->exam_period_id === $period->id, 404);
        $this->scheduler->unassign($assignment);

        return response()->json(['message' => 'Removed from the schedule.']);
    }

    public function removeSection(ExamPeriod $period, ExamSection $section): JsonResponse
    {
        abort_unless($section->exam_period_id === $period->id, 404);
        $this->scheduler->removeSection($section);

        return response()->json(['message' => 'Removed from the schedule.']);
    }

    public function check(ExamPeriod $period): JsonResponse
    {
        return response()->json(['data' => $this->scheduler->check($period)]);
    }

    public function lock(Request $request, ExamPeriod $period): JsonResponse
    {
        $this->scheduler->lock($period, $request->user()->id);

        return response()->json(['message' => 'Schedule locked.', 'status' => $period->fresh()->status]);
    }

    public function unlock(ExamPeriod $period): JsonResponse
    {
        $this->scheduler->unlock($period);

        return response()->json(['message' => 'Schedule unlocked.', 'status' => $period->fresh()->status]);
    }

    public function lateAdditions(ExamPeriod $period): JsonResponse
    {
        return response()->json(['data' => $this->scheduler->previewLateAdditions($period)]);
    }

    public function addLate(Request $request, ExamPeriod $period): JsonResponse
    {
        $ids = $request->validate(['registration_ids' => ['required', 'array', 'min:1'], 'registration_ids.*' => ['integer']])['registration_ids'];

        return response()->json($this->scheduler->addLate($period, $ids, $request->user()->id));
    }

    /** Placed students, for the print screens. */
    public function rows(Request $request, ExamPeriod $period): JsonResponse
    {
        return response()->json(['data' => $this->reports->scheduleRows($period, $this->rowFilters($request))]);
    }

    public function exportSchedule(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'exam');
        $this->reports->writeScheduleXlsx($path, $this->reports->scheduleRows($period, $this->rowFilters($request)));

        return response()->download($path, 'exam-schedule-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** Attendance lists (one sheet per room + time) as Excel, same filters as the print screen. */
    public function exportAttendance(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'att');
        $this->reports->writeAttendanceXlsx($path, $period, $this->reports->scheduleRows($period, $this->rowFilters($request)));

        return response()->download($path, 'attendance-list-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** Room door lists (one sheet per room + time) as Excel, laid out like the printed page. */
    public function exportRoom(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'room');
        $this->reports->writeRoomXlsx($path, $period, $this->reports->scheduleRows($period, $this->rowFilters($request)));

        return response()->download($path, 'room-list-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** Score lists for the lecturers (one sheet per subject + lecturer + room + time) as Excel, like the printed page. */
    public function exportScore(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'score');
        $this->reports->writeScoreXlsx($path, $period, $this->reports->scheduleRows($period, $this->rowFilters($request)));

        return response()->download($path, 'score-list-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** Attendance results (Present / Delay / Reject per student) as Excel; rooms not yet saved show "Not recorded". */
    public function exportAttendanceResults(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'attr');
        $this->reports->writeAttendanceResultsXlsx($path, $this->reports->scheduleRows($period, $this->rowFilters($request)));

        return response()->download($path, 'attendance-results-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** Score results (paid students only; absent students marked "Absent") as Excel, same filters as the print screen. */
    public function exportScoreResults(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'scr');
        $this->reports->writeScoreResultsXlsx($path, $this->reports->scheduleRows($period, $this->rowFilters($request)));

        return response()->download($path, 'score-results-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    // ---- Attendance ---------------------------------------------------------------------------------

    public function sections(Request $request, ExamPeriod $period): JsonResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;

        return response()->json(['data' => $this->reports->sections($period, $dayId)]);
    }

    public function attendance(ExamPeriod $period, ExamSection $section): JsonResponse
    {
        abort_unless($section->exam_period_id === $period->id, 404);

        return response()->json(['data' => $this->reports->attendance($section)]);
    }

    /** attendance: {assignment_id: present | reject | delay}. Students not listed stay as they are. */
    public function saveAttendance(Request $request, ExamPeriod $period, ExamSection $section): JsonResponse
    {
        abort_unless($section->exam_period_id === $period->id, 404);
        $data = $request->validate([
            'attendance' => ['present', 'array'],
            'attendance.*' => ['required', Rule::in(ExamAssignment::ATTENDANCE)],
        ]);

        DB::transaction(function () use ($section, $data, $request) {
            $ids = $section->assignments()->pluck('id')->all();
            foreach ($data['attendance'] ?? [] as $id => $value) {
                if (in_array((int) $id, $ids, true)) {
                    // An absent student handed in no paper, so a score entered earlier no longer stands.
                    $changes = ['attendance' => $value] + ($value === ExamAssignment::ABSENT ? ['score' => null] : []);
                    ExamAssignment::whereKey($id)->update($changes);
                }
            }
            $section->update(['attendance_saved_at' => now(), 'attendance_saved_by' => $request->user()->id]);
        });

        return response()->json(['data' => $this->reports->attendance($section->fresh())]);
    }

    /**
     * Finalize: every room of the day (or period) that has no saved attendance yet is saved as it stands,
     * i.e. everyone Present. Rooms already saved (with absences) are never touched.
     */
    public function finalizeAttendance(Request $request, ExamPeriod $period): JsonResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;

        $count = ExamSection::where('exam_period_id', $period->id)
            ->when($dayId, fn ($q) => $q->where('exam_day_id', $dayId))
            ->whereNull('attendance_saved_at')
            ->update(['attendance_saved_at' => now(), 'attendance_saved_by' => $request->user()->id]);

        return response()->json(['data' => ['finalized' => $count]]);
    }

    // ---- Scores ---------------------------------------------------------------------------------------

    public function scores(ExamPeriod $period, ExamSection $section): JsonResponse
    {
        abort_unless($section->exam_period_id === $period->id, 404);

        return response()->json(['data' => $this->reports->scores($section)]);
    }

    /**
     * scores: {assignment_id: number 0-100 | null}. Students not listed keep their score; null clears one.
     * Refused for a room whose attendance is not saved yet (absence is not known), for a student marked
     * Reject (absent), and for a seat whose subject is not paid.
     */
    public function saveScores(Request $request, ExamPeriod $period, ExamSection $section): JsonResponse
    {
        abort_unless($section->exam_period_id === $period->id, 404);
        abort_if($section->attendance_saved_at === null, 422, "Save this room's attendance first, so absent students are known.");

        $data = $request->validate([
            'scores' => ['present', 'array'],
            'scores.*' => ['nullable', 'numeric', 'decimal:0,2', 'min:0', 'max:'.ExamAssignment::MAX_SCORE],
        ], [
            'scores.*.max' => 'A score is out of '.ExamAssignment::MAX_SCORE.'.',
            'scores.*.decimal' => 'Use at most 2 decimal places.',
        ]);

        DB::transaction(function () use ($section, $data, $request) {
            // Lock the room's rows so a parallel attendance save cannot mark someone absent mid-way.
            $seats = $section->assignments()->with('registration')->lockForUpdate()->get()->keyBy('id');

            $errors = [];
            foreach ($data['scores'] ?? [] as $id => $score) {
                $seat = $seats->get((int) $id);
                if (! $seat || $score === null) {
                    continue;
                }
                if (! $seat->registration->is_paid) {
                    $errors["scores.{$id}"] = 'This subject is not paid, so it cannot have a score.';
                } elseif ($seat->attendance === ExamAssignment::ABSENT) {
                    $errors["scores.{$id}"] = 'This student was absent (Reject), so a score cannot be entered.';
                }
            }
            if ($errors) {
                throw ValidationException::withMessages($errors);
            }

            foreach ($data['scores'] ?? [] as $id => $score) {
                if ($seats->has((int) $id)) {
                    ExamAssignment::whereKey($id)->update(['score' => $score]);
                }
            }
            $section->update(['scores_saved_at' => now(), 'scores_saved_by' => $request->user()->id]);
        });

        return response()->json(['data' => $this->reports->scores($section->fresh())]);
    }

    // ---- Roster ---------------------------------------------------------------------------------------

    public function roster(Request $request, ExamPeriod $period): JsonResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;

        return response()->json(['data' => $this->reports->roster($period, $dayId)]);
    }

    /** Total / Present / Late / Absent counts and the absent students, for the Roster screen (not printed). */
    public function attendanceSummary(Request $request, ExamPeriod $period): JsonResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;

        return response()->json(['data' => $this->reports->attendanceSummary($period, $dayId)]);
    }

    /** The attendance overview as Excel: a Summary sheet and an Absent students sheet. Not part of the roster. */
    public function exportAttendanceSummary(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;
        $day = $dayId ? $period->days()->whereKey($dayId)->first() : null;
        $path = tempnam(sys_get_temp_dir(), 'atts');
        $this->reports->writeAttendanceSummaryXlsx($path, $period, $this->reports->attendanceSummary($period, $dayId),
            $day ? 'Exam day '.$day->exam_date->toDateString() : null);

        return response()->download($path, 'absent-students-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    public function exportRoster(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;
        $path = tempnam(sys_get_temp_dir(), 'roster');
        $this->reports->writeRosterXlsx($path, $this->reports->roster($period, $dayId));

        return response()->download($path, 'roster-of-examination-graders-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    // ---- Lecturer payment (step 08) -------------------------------------------------------------------

    public function lecturerPay(Request $request, ExamPeriod $period): JsonResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;

        return response()->json(['data' => $this->reports->lecturerPay($period, $dayId)]);
    }

    public function exportLecturerPay(Request $request, ExamPeriod $period): BinaryFileResponse
    {
        $dayId = $request->validate(['day_id' => ['nullable', 'integer']])['day_id'] ?? null;
        $path = tempnam(sys_get_temp_dir(), 'lpay');
        $this->reports->writeLecturerPayXlsx($path, $this->reports->lecturerPay($period, $dayId));

        return response()->download($path, 'lecturer-payment-'.now()->format('Y-m-d').'.xlsx', [
            'Content-Type' => 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        ])->deleteFileAfterSend();
    }

    /** The period's price per paper (US dollars), used by every subject + lecturer without its own price. */
    public function saveLecturerPayPrice(Request $request, ExamPeriod $period): JsonResponse
    {
        $price = $request->validate(['price' => self::PRICE_RULE])['price'] ?? null;
        $period->update(['lecturer_pay_price' => $price]); // logged by the period's change log

        return response()->json(['data' => $this->reports->lecturerPay($period->refresh())]);
    }

    /**
     * One subject + lecturer's own price and note. A blank price falls back to the period's price; with both
     * blank the override is removed. Only a subject + lecturer that is in this period's schedule can be priced.
     */
    public function saveLecturerPayRate(Request $request, ExamPeriod $period): JsonResponse
    {
        $data = $request->validate([
            'subject_id' => ['required', 'integer'],
            'lecturer_id' => ['required', 'integer'],
            'price' => self::PRICE_RULE,
            'note' => ['nullable', 'string', 'max:255'],
        ]);
        $scheduled = ExamSection::where('exam_period_id', $period->id)
            ->where('exam_subject_id', $data['subject_id'])->where('lecturer_id', $data['lecturer_id'])->exists();
        abort_unless($scheduled, 422, 'This subject and lecturer are not in this exam schedule.');

        $key = ['exam_period_id' => $period->id, 'exam_subject_id' => $data['subject_id'], 'lecturer_id' => $data['lecturer_id']];
        $price = $data['price'] ?? null;
        $note = trim($data['note'] ?? '') ?: null;

        // Each create / change / removal is logged against the period by the rate model.
        DB::transaction(function () use ($key, $price, $note) {
            if ($price === null && $note === null) {
                ExamLecturerPayRate::where($key)->first()?->delete();
            } else {
                ExamLecturerPayRate::updateOrCreate($key, ['price' => $price, 'note' => $note]);
            }
        });

        return response()->json(['data' => $this->reports->lecturerPay($period)]);
    }

    /** The four signature blocks under the lecturer payment list. */
    public function saveLecturerPaySigners(Request $request, ExamPeriod $period): JsonResponse
    {
        $period->update(['lecturer_pay_signers' => $this->validatedSigners($request)]);

        return response()->json(['data' => $this->reports->lecturerPaySigners($period->refresh())]);
    }

    /** US dollars per paper, at most 2 decimals; blank = no price. */
    private const PRICE_RULE = ['nullable', 'numeric', 'decimal:0,2', 'min:0', 'max:999999.99'];


    /** Correct the calculated Khmer lunar date of one exam day (blank = use the calculated one). */
    public function saveLunarDate(Request $request, ExamPeriod $period, ExamDay $day): JsonResponse
    {
        abort_unless($day->exam_period_id === $period->id, 404);
        $text = $request->validate(['lunar_date_text' => ['nullable', 'string', 'max:255']])['lunar_date_text'] ?? null;
        $day->update(['lunar_date_text' => $text ? trim($text) : null]);

        return response()->json(['data' => $this->reports->roster($period, $day->id)]);
    }

    /** The four signature blocks under the roster (heading, position, name), used by print and Excel. A blank block is not printed. */
    public function saveRosterSigners(Request $request, ExamPeriod $period): JsonResponse
    {
        $period->update(['roster_signers' => $this->validatedSigners($request)]);

        return response()->json(['data' => $this->reports->rosterSigners($period->refresh())]);
    }

    /** The four signature blocks under the score list, like the roster's but signed by different people. */
    public function saveScoreSigners(Request $request, ExamPeriod $period): JsonResponse
    {
        $period->update(['score_signers' => $this->validatedSigners($request)]);

        return response()->json(['data' => $this->reports->scoreSigners($period->refresh())]);
    }

    /** The four signature blocks under the payment list Excel (Payment step). */
    public function savePaymentSigners(Request $request, ExamPeriod $period): JsonResponse
    {
        $period->update(['payment_signers' => $this->validatedSigners($request)]);

        return response()->json(['data' => $this->reports->paymentSigners($period->refresh())]);
    }

    /** signers: exactly four {heading, position, name} blocks, trimmed. */
    private function validatedSigners(Request $request): array
    {
        $data = $request->validate([
            'signers' => ['required', 'array', 'size:4'],
            'signers.*.heading' => ['nullable', 'string', 'max:255'],
            'signers.*.position' => ['nullable', 'string', 'max:255'],
            'signers.*.name' => ['nullable', 'string', 'max:255'],
        ]);

        return array_map(fn ($s) => [
            'heading' => trim($s['heading'] ?? ''),
            'position' => trim($s['position'] ?? ''),
            'name' => trim($s['name'] ?? ''),
        ], array_values($data['signers']));
    }

    /** Score hand-in deadline printed on the exam packet labels (blank = a dotted line to fill in by hand). */
    public function saveScoreDue(Request $request, ExamPeriod $period): JsonResponse
    {
        $text = $request->validate(['score_due_text' => ['nullable', 'string', 'max:255']])['score_due_text'] ?? null;
        $period->update(['score_due_text' => $text ? trim($text) : null]);

        return response()->json(['data' => ['score_due_text' => $period->score_due_text]]);
    }

    private function rowFilters(Request $request): array
    {
        return $request->validate([
            'day_id' => ['nullable', 'integer'],
            'time_slot_id' => ['nullable', 'integer'],
            'room_id' => ['nullable', 'integer'],
            'subject_id' => ['nullable', 'integer'],
            'lecturer_id' => ['nullable', 'integer'],
            'batch' => ['nullable', 'string', 'max:60'],
            'candidate_id' => ['nullable', 'integer'],
            'section_id' => ['nullable', 'integer'],
            'search' => ['nullable', 'string', 'max:100'],
        ]);
    }
}
