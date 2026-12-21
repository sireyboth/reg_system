<?php

namespace App\Http\Controllers\Exams;

use App\Http\Controllers\Controller;
use App\Models\Exam\ExamAssignment;
use App\Models\Exam\ExamDay;
use App\Models\Exam\ExamPeriod;
use App\Models\Exam\ExamSection;
use App\Models\Exam\ExamTimeSlot;
use App\Services\Exams\ExamReports;
use Carbon\CarbonImmutable;
use Carbon\CarbonPeriod;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * Exam periods (one retake exam event each) and their timetable: exam days and time slots.
 */
class ExamPeriodController extends Controller
{
    /** Longest period accepted, in days. Keeps a typo in a year from creating hundreds of exam days. */
    private const MAX_DAYS = 62;

    public function index(): JsonResponse
    {
        $periods = ExamPeriod::query()
            ->with('campus')
            ->withCount([
                'candidates',
                'registrations',
                'registrations as paid_count' => fn ($q) => $q->where('is_paid', true),
                'assignments',
            ])
            ->orderByDesc('start_date')
            ->orderByDesc('id')
            ->get()
            ->map(fn (ExamPeriod $p) => $this->summary($p));

        return response()->json(['data' => $periods]);
    }

    public function show(ExamPeriod $period): JsonResponse
    {
        $period->load('campus')->loadCount([
            'candidates',
            'registrations',
            'registrations as paid_count' => fn ($q) => $q->where('is_paid', true),
            'assignments',
        ]);

        return response()->json(['data' => $this->detail($period)]);
    }

    /** New periods get the default time slots and one exam day per date in the range. */
    public function store(Request $request): JsonResponse
    {
        $data = $this->validatePeriod($request);

        $period = DB::transaction(function () use ($data, $request) {
            $period = ExamPeriod::create($data + ['status' => ExamPeriod::STATUS_DRAFT, 'created_by' => $request->user()->id]);

            foreach (ExamPeriod::DEFAULT_SLOTS as [$start, $end]) {
                $period->timeSlots()->create(['start_time' => $start, 'end_time' => $end]);
            }
            foreach (CarbonPeriod::create($data['start_date'], $data['end_date']) as $date) {
                $period->days()->create(['exam_date' => $date->toDateString()]);
            }

            return $period;
        });

        return $this->show($period->fresh())->setStatusCode(201);
    }

    /** Title, term line and note. Changing the date range adds the new dates; dates outside it must be free. */
    public function update(Request $request, ExamPeriod $period): JsonResponse
    {
        $data = $this->validatePeriod($request);
        $removeScheduled = $request->boolean('remove_scheduled');

        DB::transaction(function () use ($period, $data, $removeScheduled) {
            $start = CarbonImmutable::parse($data['start_date']);
            $end = CarbonImmutable::parse($data['end_date']);

            $outside = $period->days()->get()->filter(fn (ExamDay $d) => $d->exam_date->lt($start) || $d->exam_date->gt($end));
            $used = $outside->filter(fn (ExamDay $d) => ExamSection::where('exam_day_id', $d->id)->exists());
            if ($used->isNotEmpty()) {
                if (! $removeScheduled) {
                    throw ValidationException::withMessages([
                        'start_date' => ['Exams are already scheduled on '.$used->map(fn ($d) => $d->exam_date->format('j M Y'))->implode(', ').'. Keep those dates inside the period, or remove them and unschedule their exams.'],
                    ]);
                }
                // Confirmed by the user: take those days' exams out of the schedule (students go back to unplaced).
                $this->ensureEditable($period);
                foreach ($used as $day) {
                    ExamAssignment::where('exam_day_id', $day->id)->delete();
                    ExamSection::where('exam_day_id', $day->id)->delete();
                }
            }

            if ($start->ne($period->start_date) || $end->ne($period->end_date)) {
                ExamDay::whereIn('id', $outside->pluck('id'))->delete();
                $existing = $period->days()->pluck('exam_date')->map(fn ($d) => $d->toDateString())->all();
                foreach (CarbonPeriod::create($start, $end) as $date) {
                    if (! in_array($date->toDateString(), $existing, true)) {
                        $period->days()->create(['exam_date' => $date->toDateString()]);
                    }
                }
            }

            $period->update($data);
        });

        return $this->show($period->fresh());
    }

    public function destroy(ExamPeriod $period): JsonResponse
    {
        abort_if($period->isLocked(), 422, 'A locked exam period cannot be deleted.');

        DB::transaction(function () use ($period) {
            // Children first: sections and assignments refer to days and slots with restrict.
            $period->assignments()->delete();
            $period->sections()->delete();
            $period->delete();
        });

        return response()->json(['message' => 'Deleted.']);
    }

    /**
     * Replaces the period's time slots with the given list. Slots may not overlap, and a slot that
     * already has exams can be moved but not removed.
     */
    public function saveTimeSlots(Request $request, ExamPeriod $period): JsonResponse
    {
        $this->ensureEditable($period);

        $data = $request->validate([
            'slots' => ['required', 'array', 'min:1', 'max:12'],
            'slots.*.id' => ['nullable', 'integer'],
            'slots.*.start_time' => ['required', 'date_format:H:i'],
            'slots.*.end_time' => ['required', 'date_format:H:i'],
        ]);

        $slots = collect($data['slots'])->map(fn ($s, $i) => $s + ['index' => $i])->sortBy('start_time')->values();

        $errors = [];
        foreach ($slots as $i => $slot) {
            if ($slot['end_time'] <= $slot['start_time']) {
                $errors["slots.{$slot['index']}.end_time"] = ['The end time must be after the start time.'];
            }
            $next = $slots[$i + 1] ?? null;
            if ($next && $next['start_time'] < $slot['end_time']) {
                $errors["slots.{$next['index']}.start_time"] = ["Overlaps {$slot['start_time']} - {$slot['end_time']}. Time slots may not overlap."];
            }
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }

        DB::transaction(function () use ($period, $slots) {
            $current = $period->timeSlots()->get()->keyBy('id');
            $kept = $slots->pluck('id')->filter()->all();

            $removed = $current->reject(fn (ExamTimeSlot $s) => in_array($s->id, $kept, true));
            $used = $removed->filter(fn (ExamTimeSlot $s) => ExamSection::where('exam_time_slot_id', $s->id)->exists());
            if ($used->isNotEmpty()) {
                throw ValidationException::withMessages([
                    'slots' => ['Exams are already scheduled at '.$used->map->label()->implode(', ').'. Move those exams before removing the time slot.'],
                ]);
            }
            ExamTimeSlot::whereIn('id', $removed->pluck('id'))->delete();

            // Two passes so swapping start times never trips the (period, start_time) unique key.
            foreach ($slots as $slot) {
                if (! empty($slot['id']) && $current->has($slot['id'])) {
                    $current[$slot['id']]->update(['start_time' => '00:00:'.str_pad((string) $slot['index'], 2, '0', STR_PAD_LEFT)]);
                }
            }
            foreach ($slots as $slot) {
                $values = ['start_time' => $slot['start_time'], 'end_time' => $slot['end_time']];
                if (! empty($slot['id']) && $current->has($slot['id'])) {
                    $current[$slot['id']]->update($values);
                } else {
                    $period->timeSlots()->create($values);
                }
            }
        });

        return $this->show($period->fresh());
    }

    /** Which dates of the period are exam days. Days that already have exams cannot be removed. */
    public function saveDays(Request $request, ExamPeriod $period): JsonResponse
    {
        $this->ensureEditable($period);

        $data = $request->validate([
            'dates' => ['required', 'array', 'min:1'],
            'dates.*' => ['required', 'date_format:Y-m-d', 'distinct',
                'after_or_equal:'.$period->start_date->toDateString(), 'before_or_equal:'.$period->end_date->toDateString()],
        ]);

        DB::transaction(function () use ($period, $data) {
            $current = $period->days()->get();
            $removed = $current->reject(fn (ExamDay $d) => in_array($d->exam_date->toDateString(), $data['dates'], true));
            $used = $removed->filter(fn (ExamDay $d) => ExamSection::where('exam_day_id', $d->id)->exists());
            if ($used->isNotEmpty()) {
                throw ValidationException::withMessages([
                    'dates' => ['Exams are already scheduled on '.$used->map(fn ($d) => $d->exam_date->format('j M Y'))->implode(', ').'.'],
                ]);
            }
            ExamDay::whereIn('id', $removed->pluck('id'))->delete();

            $existing = $current->map(fn ($d) => $d->exam_date->toDateString())->all();
            foreach ($data['dates'] as $date) {
                if (! in_array($date, $existing, true)) {
                    $period->days()->create(['exam_date' => $date]);
                }
            }
        });

        return $this->show($period->fresh());
    }

    private function validatePeriod(Request $request): array
    {
        $campusIds = $request->user()->campusIds();
        $data = $request->validate([
            // A campus user can only create or move a period within their own campuses.
            'campus_id' => ['required', 'integer', 'exists:campuses,id', ...($campusIds === null ? [] : [Rule::in($campusIds)])],
            'title' => ['required', 'string', 'max:255'],
            'term_title' => ['nullable', 'string', 'max:255'],
            'start_date' => ['required', 'date_format:Y-m-d'],
            'end_date' => ['required', 'date_format:Y-m-d', 'after_or_equal:start_date'],
            'note' => ['nullable', 'string', 'max:2000'],
        ]);

        if (CarbonImmutable::parse($data['start_date'])->diffInDays(CarbonImmutable::parse($data['end_date'])) >= self::MAX_DAYS) {
            throw ValidationException::withMessages(['end_date' => ['An exam period can be at most '.self::MAX_DAYS.' days long.']]);
        }

        return $data;
    }

    private function ensureEditable(ExamPeriod $period): void
    {
        abort_if($period->isLocked(), 422, 'The schedule is locked. Unlock it before changing exam days or time slots.');
    }

    private function summary(ExamPeriod $p): array
    {
        return [
            'id' => $p->id,
            'public_code' => $p->public_code,
            'campus_id' => $p->campus_id,
            'campus' => $p->campus ? ['id' => $p->campus->id, 'name_en' => $p->campus->name_en, 'name_kh' => $p->campus->name_kh] : null,
            'title' => $p->title,
            'term_title' => $p->term_title,
            'start_date' => $p->start_date->toDateString(),
            'end_date' => $p->end_date->toDateString(),
            'status' => $p->status,
            'locked_at' => $p->locked_at?->toIso8601String(),
            'note' => $p->note,
            'score_due_text' => $p->score_due_text,
            'candidates_count' => (int) $p->candidates_count,
            'registrations_count' => (int) $p->registrations_count,
            'paid_count' => (int) $p->paid_count,
            'assignments_count' => (int) $p->assignments_count,
            'created_at' => $p->created_at?->toIso8601String(),
        ];
    }

    private function detail(ExamPeriod $p): array
    {
        $usedSlots = ExamSection::where('exam_period_id', $p->id)->distinct()->pluck('exam_time_slot_id')->all();
        $usedDays = ExamSection::where('exam_period_id', $p->id)->distinct()->pluck('exam_day_id')->all();

        return $this->summary($p) + [
            // Same subject registered by many students counts once.
            'subjects_count' => (int) $p->registrations()->distinct()->count('exam_subject_id'),
            // A student with several paid subjects counts once (paid_count counts subjects).
            'paid_students_count' => (int) $p->registrations()->where('is_paid', true)->distinct()->count('exam_candidate_id'),
            // Rooms (room + subject + time) and how many have saved attendance. When every room is saved
            // (Finalize does the rest), printing and attendance are finished: the stepper marks both done.
            'sections_count' => (int) $p->sections()->count(),
            'attendance_saved_count' => (int) $p->sections()->whereNotNull('attendance_saved_at')->count(),
            // Score entry (step 07) is done when every room's scores have been saved at least once.
            'scores_saved_count' => (int) $p->sections()->whereNotNull('scores_saved_at')->count(),
            // Lecturer payment (step 08): the period's price per paper in US dollars (null = not set yet).
            'lecturer_pay_price' => $p->lecturer_pay_price,
            'time_slots' => $p->timeSlots()->get()->map(fn (ExamTimeSlot $s) => [
                'id' => $s->id,
                'start_time' => substr($s->start_time, 0, 5),
                'end_time' => substr($s->end_time, 0, 5),
                'in_use' => in_array($s->id, $usedSlots, true),
            ])->values(),
            'days' => $p->days()->get()->map(fn (ExamDay $d) => [
                'id' => $d->id,
                'date' => $d->exam_date->toDateString(),
                'lunar_date_text' => $d->lunar_date_text,
                'in_use' => in_array($d->id, $usedDays, true),
            ])->values(),
            'score_signers' => app(ExamReports::class)->scoreSigners($p),
            'payment_signers' => app(ExamReports::class)->paymentSigners($p),
            'default_time_slots' => collect(ExamPeriod::DEFAULT_SLOTS)->map(fn ($s) => ['start_time' => $s[0], 'end_time' => $s[1]]),
        ];
    }
}
