<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AcademicEvent;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\Holiday;
use App\Models\Batch;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use App\Services\Attendance\AcademicCalendarExporter;
use App\Services\Attendance\AcademicCalendarImporter;
use App\Services\Attendance\AcademicTerms;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * The Academic Calendar page: lecturers read it, the Registrar's Office changes it (routes/api.php).
 * A lecturer only gets the dates of the classes they teach (visibleEvents).
 * Every change also refreshes the semester dates that classes follow (AcademicTerms).
 */
class AcademicEventController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $events = $this->visibleEvents($request->user())->orderBy('date')->orderBy('id')->get();
        $batches = Batch::query()->orderBy('code')
            ->when(LecturerAccounts::isLecturerAccount($request->user()), fn ($q) => $q->whereKey($events->pluck('batch_id')->unique()->all()));

        return response()->json([
            'data' => $events->map->toRow(),
            'holidays' => Holiday::rows(),
            'batches' => $batches->get()->map(fn (Batch $b) => ['id' => $b->id, 'code' => $b->code ?: $b->name_en]),
        ]);
    }

    public function export(Request $request, AcademicCalendarExporter $exporter): BinaryFileResponse
    {
        $batch = $request->validate(['batch_id' => ['nullable', 'integer']])['batch_id'] ?? null;
        $events = $this->visibleEvents($request->user())->with('batch')->when($batch, fn ($q) => $q->where('batch_id', $batch))
            ->orderBy('batch_id')->orderBy('year_level')->orderBy('semester')->orderBy('date')->orderBy('id')->get();
        $path = tempnam(sys_get_temp_dir(), 'calendar');
        $exporter->write($events, Holiday::rows(), $path);

        return response()->download($path, 'academic-calendar.xlsx')->deleteFileAfterSend();
    }

    public function store(Request $request, AcademicTerms $terms): JsonResponse
    {
        $data = $this->validated($request);
        $event = DB::transaction(function () use ($data, $terms) {
            $event = AcademicEvent::create($data);
            $this->sync($terms, $event);

            return $event;
        });

        return response()->json(['data' => $event->toRow()], 201);
    }

    public function update(Request $request, AcademicEvent $event, AcademicTerms $terms): JsonResponse
    {
        $data = $this->validated($request);
        DB::transaction(function () use ($data, $event, $terms) {
            $before = clone $event;
            $event->update($data);
            $this->sync($terms, $before); // it may have moved to another batch or semester
            $this->sync($terms, $event);
        });

        return response()->json(['data' => $event->toRow()]);
    }

    public function destroy(Request $request, AcademicEvent $event, AcademicTerms $terms): JsonResponse
    {
        DB::transaction(function () use ($request, $event, $terms) {
            $event->delete();
            $terms->sync($event->batch_id, $event->year_level, $event->semester, $request->user()->id);
        });

        return response()->json(['message' => 'Removed.']);
    }

    public function import(Request $request, AcademicCalendarImporter $importer): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:5120', 'mimes:xlsx,csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
            'fixes' => ['sometimes', 'array'],
            'fixes.*' => ['date_format:Y-m-d'],
            'exam_rows' => ['sometimes', 'array'],
            'exam_rows.*' => ['integer'],
        ]);
        $file = $request->file('file');
        $report = $importer->import($file->getRealPath(), $file->getClientOriginalExtension(), $request->boolean('dry_run'),
            $data['fixes'] ?? [], array_map('intval', $data['exam_rows'] ?? []), $request->user()->id);

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /**
     * The office sees every date. A lecturer sees, for each batch and semester they teach: term start and end,
     * make-up class start and end, and the result announcements (public holidays are added for everyone).
     */
    private function visibleEvents(User $user): Builder
    {
        $query = AcademicEvent::query();
        if (! LecturerAccounts::isLecturerAccount($user)) {
            return $query;
        }

        $taught = AttendanceClass::query()->visibleTo($user)->with('students:students.id,students.batch_id')->get()
            ->flatMap(function (AttendanceClass $class) {
                $study = array_intersect(array_map('intval', (array) $class->weekdays), [6, 7]) ? 'weekend' : 'weekday';
                // A class of chosen students may have no batch of its own: then its students' batches.
                $batches = $class->batch_id ? [$class->batch_id] : $class->students->pluck('batch_id')->filter()->unique();

                return collect($batches)->map(fn ($batch) => [$batch, $class->year_level, $class->semester, $study]);
            })
            ->unique(fn (array $group) => implode('-', $group));

        return $query
            ->where(fn (Builder $q) => $q
                ->where(fn (Builder $w) => $w->whereIn('kind', ['term', 'makeup'])->whereIn('phase', ['start', 'end']))
                ->orWhere('kind', 'result'))
            ->where(function (Builder $q) use ($taught) {
                $q->whereRaw('1 = 0'); // no classes yet: no dates
                foreach ($taught as [$batch, $year, $semester, $study]) {
                    $q->orWhere(fn (Builder $w) => $w->where('batch_id', $batch)->where('year_level', $year)
                        ->where('semester', $semester)->whereIn('study', ['', $study]));
                }
            });
    }

    private function sync(AcademicTerms $terms, AcademicEvent $event): void
    {
        $terms->sync($event->batch_id, $event->year_level, $event->semester, $event->updated_by);
    }

    private function validated(Request $request): array
    {
        $data = $request->validate([
            'batch_id' => ['required', 'integer', Rule::exists('batches', 'id')],
            'year_level' => ['required', 'integer', 'between:0,'.config('students.max_year_level')],
            'semester' => ['required', 'integer', 'between:0,'.config('students.semesters_per_year')],
            'study' => ['nullable', Rule::in(['weekday', 'weekend'])],
            'intake' => ['nullable', 'integer', 'between:0,4'],
            'kind' => ['required', Rule::in(AcademicEvent::KINDS)],
            'phase' => ['nullable', Rule::in(['start', 'end'])],
            'sitting' => ['nullable', 'integer', 'between:0,2'],
            'title' => ['required', 'string', 'max:200'],
            'date' => ['required', 'date_format:Y-m-d'],
        ]);

        return [...$data, 'study' => $data['study'] ?? '', 'intake' => $data['intake'] ?? 0, 'phase' => $data['phase'] ?? '',
            'sitting' => $data['sitting'] ?? 0, 'updated_by' => $request->user()->id];
    }
}
