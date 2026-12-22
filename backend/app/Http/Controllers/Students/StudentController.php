<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Http\Requests\StudentRequest;
use App\Http\Resources\StudentResource;
use App\Models\ActivityLog;
use App\Models\Student;
use App\Models\StudentPreviousEducation;
use App\Models\StudentTermRecord;
use App\Models\StudentTransfer;
use App\Support\StudentDuplicates;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Http\Resources\Json\AnonymousResourceCollection;
use Illuminate\Support\Arr;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/** Routes are guarded by permission:students.* middleware in routes/api.php. */
class StudentController extends Controller
{
    private const SORTABLE = ['student_code', 'name_en', 'name_kh', 'registered_at', 'date_of_birth', 'created_at'];

    public function index(Request $request): AnonymousResourceCollection
    {
        $filters = $request->validate([
            ...self::filterRules(),
            'sort' => ['nullable', Rule::in(self::SORTABLE)],
            'direction' => ['nullable', Rule::in(['asc', 'desc'])],
            'per_page' => ['nullable', 'integer', 'min:5', 'max:200'],
        ]);

        $students = Student::query()
            ->with(Student::LIST_RELATIONS)
            // The status of the student's current semester (Active, Unpaid, Dropout...), read
            // in the same query so the list shows it without one query per row.
            ->select('students.*')
            ->addSelect(['current_term_status' => StudentTermRecord::query()
                ->select('status')
                ->whereColumn('student_id', 'students.id')
                ->whereColumn('year_level', 'students.current_year_level')
                ->whereColumn('semester', 'students.current_semester')
                ->latest('id')
                ->limit(1)])
            ->when($request->boolean('trashed'), fn ($q) => $q->onlyTrashed())
            ->filter($filters)
            ->when(
                $filters['sort'] ?? null,
                fn ($q, $sort) => $q->orderBy($sort, $filters['direction'] ?? 'asc'),
                fn ($q) => $q->latest('id'),
            )
            ->paginate($filters['per_page'] ?? 20);

        return StudentResource::collection($students);
    }

    /** Filters shared by the list and the Excel export. */
    public static function filterRules(): array
    {
        return [
            'search' => ['nullable', 'string', 'max:100'],
            'batch_id' => ['nullable', 'integer'],
            'faculty_id' => ['nullable', 'integer'],
            'major_id' => ['nullable', 'integer'],
            'campus_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
            'degree_type_id' => ['nullable', 'integer'],
            'intake_id' => ['nullable', 'integer'],
            'class_group_id' => ['nullable', 'integer'],
            'status' => ['nullable', 'string', 'max:30'],
            'term_status' => ['nullable', 'string', 'max:30'],
            'gender' => ['nullable', Rule::in(array_keys(config('students.genders')))],
            'year_level' => ['nullable', 'integer', 'min:1'],
            'semester' => ['nullable', 'integer', 'min:1'],
            'registered_from' => ['nullable', 'date'],
            'registered_to' => ['nullable', 'date'],
            'trashed' => ['nullable', 'boolean'],
            // Only these students, as a comma list ("12,40,41"): export of the ticked rows.
            'ids' => ['nullable', 'string', 'max:12000', 'regex:/^\d+(,\d+)*$/'],
        ];
    }

    public function show(Student $student): StudentResource
    {
        return new StudentResource($student->load(Student::DETAIL_RELATIONS));
    }

    public function store(StudentRequest $request): JsonResponse
    {
        $data = $request->validated();
        $userId = $request->user()->id;

        $student = DB::transaction(function () use ($data, $userId) {
            $student = Student::create([
                ...Arr::only($data, Student::FORM_FIELDS),
                'created_by' => $userId,
                'updated_by' => $userId,
            ]);

            $student->logStatusChange(null, 'Registered', $data['registered_at'] ?? null, $userId);

            // Starting semester, e.g. Y1S1 (or Y2S1 for a transfer student).
            if (! empty($data['year_level'])) {
                $student->termRecords()->create([
                    'year_level' => $data['year_level'],
                    'semester' => $data['semester'],
                    'academic_year_id' => $data['academic_year_id'] ?? null,
                    'class_group_id' => $data['class_group_id'] ?? null,
                    'status' => $data['term_status'] ?? 'active',
                    'registered_at' => now(),
                    'created_by' => $userId,
                ]);
            }

            $this->saveRelated($student, $data);

            return $student;
        });

        return (new StudentResource($student->fresh(Student::DETAIL_RELATIONS)))
            ->response()->setStatusCode(201);
    }

    public function update(StudentRequest $request, Student $student): StudentResource
    {
        $data = $request->validated();
        $userId = $request->user()->id;

        DB::transaction(function () use ($student, $data, $userId) {
            $student->fill([...Arr::only($data, Student::FORM_FIELDS), 'updated_by' => $userId]);
            $oldStatus = $student->isDirty('status') ? $student->getOriginal('status') : null;
            $student->save();

            if ($oldStatus !== null) {
                $student->logStatusChange($oldStatus, $data['status_reason'] ?? null, $data['status_effective_date'] ?? null, $userId);
            }

            $this->saveRelated($student, $data);
        });

        return new StudentResource($student->fresh(Student::DETAIL_RELATIONS));
    }

    /** Soft delete: the record and its history stay in the database and can be restored. */
    public function destroy(Student $student): JsonResponse
    {
        $student->delete();

        return response()->json(['message' => 'Student deleted.']);
    }

    /** Brings back a deleted student. Fails if the same ID + major + batch has been registered since. */
    public function restore(Student $student): StudentResource
    {
        $clash = StudentDuplicates::find($student->student_code, $student->major_id, $student->batch_id, $student->id);
        if ($clash) {
            throw ValidationException::withMessages(['student_code' => [StudentDuplicates::message($clash)]]);
        }

        $student->restore();

        return new StudentResource($student->fresh(Student::DETAIL_RELATIONS));
    }

    /** Field-level change log for the History tab, newest first. */
    public function activity(Request $request, Student $student): JsonResponse
    {
        $logs = $student->activityLogs()->with('causer:id,name')->paginate(30);

        $logs->getCollection()->transform(fn (ActivityLog $log) => [
            'id' => $log->id,
            'record_type' => $log->record_type,
            'record_id' => $log->record_id,
            'event' => $log->event,
            'old' => $log->properties['old'] ?? null,
            'new' => $log->properties['new'] ?? null,
            'context' => $log->properties['context'] ?? null,
            'causer' => $log->causer?->name,
            'created_at' => $log->created_at?->toIso8601String(),
        ]);

        return response()->json($logs);
    }

    /**
     * Saves the optional high school and transfer sections. A section that is sent with every
     * field blank is removed; a section that is not sent at all is left unchanged.
     */
    private function saveRelated(Student $student, array $data): void
    {
        $sections = [
            'previous_education' => ['previousEducation', StudentPreviousEducation::FIELDS],
            'transfer' => ['transfer', StudentTransfer::FIELDS],
        ];

        foreach ($sections as $key => [$relation, $fields]) {
            if (! array_key_exists($key, $data)) {
                continue;
            }

            $values = Arr::only($data[$key] ?? [], $fields);
            $existing = $student->{$relation}()->first();

            if (array_filter($values, fn ($v) => $v !== null && $v !== '') === []) {
                $existing?->delete();
            } elseif ($existing) {
                $existing->fill($values)->save();
            } else {
                $student->{$relation}()->create($values);
            }
        }
    }
}
