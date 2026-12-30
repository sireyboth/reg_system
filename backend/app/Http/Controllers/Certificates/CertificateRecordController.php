<?php

namespace App\Http\Controllers\Certificates;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\CertificateRecord;
use App\Models\CurriculumSubject;
use App\Models\DegreeType;
use App\Models\FoundationCourse;
use App\Models\Letter;
use App\Models\LookupOption;
use App\Models\Major;
use App\Services\Certificates\CertificateRecordData;
use App\Services\Certificates\CertificateScores;
use App\Services\Certificates\StudentPrefill;
use App\Services\Courses\CourseResolver;
use App\Services\Letters\OneTimeDocuments;
use App\Services\Letters\StatusBuilder;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;

/**
 * /api/certificate-records: the one place a certificate's data is typed (details, payments, scores, registers).
 * Standalone from the student list. What may be printed is worked out by CertificateEligibility, never here.
 */
class CertificateRecordController extends Controller
{
    private const PER_PAGE = 25;

    public function __construct(private CertificateRecordData $data, private CertificateScores $scores, private OneTimeDocuments $oneTime, private CourseResolver $courses, private StatusBuilder $status) {}

    public function index(Request $request): JsonResponse
    {
        $f = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'degree' => ['nullable', Rule::in(['associate', 'bachelor', 'unset'])],
            // "any" or a one-time letter type code: records that already have that document issued.
            'one_time' => ['nullable', Rule::in(['any', ...array_keys($this->oneTime->types())])],
            'page' => ['nullable', 'integer', 'min:1'],
        ]);

        $records = CertificateRecord::query()
            ->when($f['search'] ?? null, function ($q, $s) {
                $s = trim($s);
                $q->where(fn ($q) => $q->where('student_code', 'like', "%{$s}%")
                    ->orWhere('en_surname', 'like', "%{$s}%")->orWhere('en_given_name', 'like', "%{$s}%")
                    ->orWhere('kh_surname', 'like', "%{$s}%")->orWhere('kh_given_name', 'like', "%{$s}%"));
            })
            ->when($f['degree'] ?? null, function ($q, $degree) {
                // "unset" = empty, or a word that is neither Associate nor Bachelor (see CertificateRecord::degreeKind).
                $kinds = array_keys(config('students.certificates.degrees'));
                if ($degree === 'unset') {
                    $q->where(function ($q) use ($kinds) {
                        $q->whereNull('degree')->orWhereRaw("trim(degree) = ''");
                        $q->orWhere(function ($q) use ($kinds) {
                            foreach ($kinds as $kind) {
                                $q->whereRaw('lower(degree) not like ?', ["%{$kind}%"]);
                            }
                        });
                    });
                } else {
                    $q->whereRaw('lower(degree) like ?', ["%{$degree}%"]);
                }
            })
            ->when($f['one_time'] ?? null, fn ($q, $type) => $this->oneTime->whereHasIssued($q, $type === 'any' ? null : $type))
            ->with(['placeOfBirthProvince', 'currentAddressProvince'])
            ->latest('id')
            ->paginate(self::PER_PAGE);

        // One query for the page's one-time documents, not one per row.
        $issued = $this->oneTime->forRecords($records->getCollection()->pluck('id')->all());

        return response()->json([
            ...$records->toArray(),
            'data' => $records->getCollection()->map(fn ($r) => [...$this->present($r), 'issued_one_time' => $issued[$r->id]])->all(),
        ]);
    }

    public function show(CertificateRecord $certificateRecord): JsonResponse
    {
        return response()->json(['data' => $this->presentFull($certificateRecord)]);
    }

    public function store(Request $request): JsonResponse
    {
        $input = $this->validated($request);

        $courses = null;
        $record = DB::transaction(function () use ($request, $input, &$courses) {
            $record = CertificateRecord::create([...$input['details'], ...$input['extras'], 'created_by' => $request->user()->id, 'updated_by' => $request->user()->id]);
            // Courses are created in the same transaction as the scores: a failed save leaves no course behind.
            $courses = $this->courses->resolve($input['semesters'], $request->user());
            $this->data->save($record, $courses['semesters']);

            return $record;
        });

        return response()->json(['data' => $this->presentFull($record), 'courses' => $this->coursesSummary($courses)], 201);
    }

    public function update(Request $request, CertificateRecord $certificateRecord): JsonResponse
    {
        $input = $this->validated($request, $certificateRecord);

        $courses = null;
        DB::transaction(function () use ($request, $input, $certificateRecord, &$courses) {
            $certificateRecord->update([...$input['details'], ...$input['extras'], 'updated_by' => $request->user()->id]);
            $stored = $certificateRecord->results()->get(['id', 'code', 'title'])->keyBy('id')->map->only(['code', 'title'])->all();
            $courses = $this->courses->resolve($input['semesters'], $request->user(), $stored);
            $this->data->save($certificateRecord, $courses['semesters']);
        });

        return response()->json(['data' => $this->presentFull($certificateRecord->refresh()), 'courses' => $this->coursesSummary($courses)]);
    }

    public function destroy(CertificateRecord $certificateRecord): JsonResponse
    {
        $certificateRecord->delete(); // soft delete: kept in the activity log

        return response()->json(null, 204);
    }

    /** What the browser shows after a save: the courses added to the catalogue and titles that were not saved. */
    private function coursesSummary(array $resolved): array
    {
        return ['created' => $resolved['created'], 'notices' => $resolved['notices']];
    }

    /** Calculated values for the unsaved form: the same services as a saved record, nothing is stored. */
    public function preview(Request $request): JsonResponse
    {
        $input = $this->validated($request, null, forPreview: true);
        $eval = $this->data->evaluateDraft(
            $input['details'], $input['extras']['paid_semesters'] ?? [], (bool) ($input['extras']['in_register_in'] ?? false),
            (bool) ($input['extras']['in_register_out'] ?? false), $input['semesters'], array_keys($input['extras']['transferred_from'] ?? []),
        );

        return response()->json(['data' => ['calc' => $this->presentCalc($eval)]]);
    }

    /** Grade scale and pass mark, for the live letter / grade point next to a typed score. */
    public function gradeScale(): JsonResponse
    {
        return response()->json(['data' => $this->scores->gradeScale()]);
    }

    /** Warns while typing: is this Student ID already on another record? */
    public function checkCode(Request $request): JsonResponse
    {
        $q = $request->validate(['student_code' => ['required', 'string', 'max:30'], 'ignore_id' => ['nullable', 'integer']]);
        $existing = $this->findByCode($q['student_code'], isset($q['ignore_id']) ? (int) $q['ignore_id'] : null);

        return response()->json(['data' => ['existing' => $existing ? $this->brief($existing) : null]]);
    }

    /** Details of the student with this ID to pre-fill a new record (null data = not in the system: type it by hand). */
    public function fromStudent(Request $request, StudentPrefill $prefill): JsonResponse
    {
        $q = $request->validate(['student_code' => ['required', 'string', 'max:30']]);

        return response()->json(['data' => $prefill->forCode($q['student_code'])]);
    }

    /**
     * Subjects of one semester, matched by the typed major, degree and batch. They come from Academic Setup >
     * Subjects, or with source=foundation from Academic Setup > Foundation courses (Year I only, no degree needed).
     */
    public function setupSubjects(Request $request): JsonResponse
    {
        $q = $request->validate([
            'source' => ['nullable', Rule::in(['subjects', 'foundation'])],
            'semester' => ['required', 'integer', 'between:1,8', Rule::when($request->input('source') === 'foundation', ['max:2'])],
            'major' => ['nullable', 'string', 'max:150'],
            'degree' => ['nullable', 'string', 'max:100'],
            'batch' => ['nullable', 'string', 'max:60'],
        ]);

        $norm = fn (?string $v) => mb_strtolower(trim((string) $v));
        $major = $norm($q['major'] ?? null) === '' ? null : Major::query()->whereRaw('lower(name_en) = ?', [$norm($q['major'])])->orWhereRaw('lower(code) = ?', [$norm($q['major'])])->first();
        $kind = CertificateRecord::degreeKind($q['degree'] ?? null);
        $degree = $kind ? DegreeType::whereRaw('lower(name_en) like ?', ["%{$kind}%"])->first() : null;
        $batch = $norm($q['batch'] ?? null) === '' ? null : Batch::query()->whereRaw('lower(code) = ?', [$norm($q['batch'])])->orWhereRaw('lower(name_en) = ?', [$norm($q['batch'])])->first();

        if (($q['source'] ?? null) === 'foundation') {
            return $this->foundationSubjects($major, $batch, (int) $q['semester']);
        }

        if (! $major || ! $degree) {
            return response()->json(['data' => [], 'message' => 'Subjects setup has no match: check the major and degree.']);
        }

        $subjects = CurriculumSubject::query()->forCurriculum($major->id, $degree->id, $batch?->start_year)
            ->where('semester_no', $q['semester'])->ordered()->get();

        return response()->json([
            'data' => $subjects->map(fn ($s) => ['code' => $s->code, 'title' => $s->name_en, 'credits' => $s->credits, 'is_special' => $s->is_special])->all(),
            'message' => $subjects->isEmpty() ? 'Subjects setup has no subjects for this major, degree and batch in this semester.' : null,
        ]);
    }

    private function foundationSubjects(?Major $major, ?Batch $batch, int $semester): JsonResponse
    {
        if (! $major || ! $batch) {
            return response()->json(['data' => [], 'message' => 'Foundation courses have no match: check the batch and major.']);
        }

        $rows = FoundationCourse::with('course')->where('batch_id', $batch->id)->where('major_id', $major->id)
            ->where('semester_no', $semester)->orderBy('sort_order')->get();

        return response()->json([
            'data' => $rows->map(fn (FoundationCourse $f) => ['code' => $f->course->code, 'title' => $f->course->title, 'credits' => $f->course->credits, 'is_special' => false])->all(),
            'message' => $rows->isEmpty() ? "No foundation courses for {$batch->name_en} · {$major->name_en}, semester {$semester}. Add them in Academic Setup > Foundation courses." : null,
        ]);
    }

    // ---- Helpers ----------------------------------------------------------------------------------------

    /**
     * @return array{details: array, extras: array, semesters: array<int, list<array>>}
     *                                                                                  details: the typed fields; extras: payments and registers (only what was sent); semesters: score rows (only what was sent)
     */
    private function validated(Request $request, ?CertificateRecord $current = null, bool $forPreview = false): array
    {
        $max = $this->scores->maxSemester($request->input('degree'));
        $codes = config('students.grading.special_codes');

        $data = $request->validate([
            'student_code' => ['nullable', 'string', 'max:30'],
            'en_surname' => ['nullable', 'string', 'max:100'],
            'en_given_name' => ['nullable', 'string', 'max:100'],
            'kh_surname' => ['nullable', 'string', 'max:100'],
            'kh_given_name' => ['nullable', 'string', 'max:100'],
            'gender' => ['nullable', Rule::in(['M', 'F'])],
            'date_of_birth' => ['nullable', 'date', 'before:today'],
            'nationality' => ['nullable', 'string', 'max:60'],
            // A province, or "Other" typed text (outside Cambodia): both texts or neither.
            'place_of_birth_province_id' => ['nullable', 'integer', 'exists:provinces,id'],
            'place_of_birth_other_en' => ['nullable', 'string', 'max:255', 'required_with:place_of_birth_other_kh'],
            'place_of_birth_other_kh' => ['nullable', 'string', 'max:255', 'required_with:place_of_birth_other_en'],
            'current_address_province_id' => ['nullable', 'integer', 'exists:provinces,id'],
            'current_address_other_en' => ['nullable', 'string', 'max:255', 'required_with:current_address_other_kh'],
            'current_address_other_kh' => ['nullable', 'string', 'max:255', 'required_with:current_address_other_en'],
            'batch' => ['nullable', 'string', 'max:60'],
            'major' => ['nullable', 'string', 'max:150'],
            'degree' => ['nullable', 'string', 'max:100'],
            'academic_year' => ['nullable', 'string', 'max:20'],
            'exam_date' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:2000'],
            'paid_semesters' => ['sometimes', 'array', 'max:8'],
            'paid_semesters.*' => ['integer', 'between:1,'.$max, 'distinct'],
            'in_register_in' => ['sometimes', 'boolean'],
            'in_register_out' => ['sometimes', 'boolean'],
            // Institution per transferred academic year (1-4): {"1": "Asia HRDI"}.
            'transferred_from' => ['sometimes', 'nullable', 'array'],
            'transferred_from.*' => ['nullable', 'string', 'max:150'],
            'semesters' => ['sometimes', 'array'],
            'semesters.*' => ['array', 'max:40'],
            'semesters.*.*.id' => ['nullable', 'integer'],
            'semesters.*.*.retake_of_id' => ['nullable', 'integer'],
            'semesters.*.*.code' => ['nullable', 'string', 'max:30'],
            'semesters.*.*.title' => ['required', 'string', 'max:255'],
            'semesters.*.*.credits' => ['nullable', 'numeric', 'between:0,30'],
            'semesters.*.*.score' => ['nullable', 'numeric', 'between:0,100'],
            'semesters.*.*.special_code' => ['nullable', Rule::in($codes)],
            'semesters.*.*.is_special' => ['sometimes', 'boolean'],
        ]);

        $details = array_map(fn ($v) => is_string($v) ? (trim($v) === '' ? null : trim($v)) : $v, array_intersect_key($data, array_flip(CertificateRecord::FIELDS)));
        $details += array_fill_keys(CertificateRecord::FIELDS, null);
        // A chosen province wins: stale Other text is dropped so it cannot come back later.
        foreach (['place_of_birth', 'current_address'] as $place) {
            if ($details["{$place}_province_id"] !== null) {
                $details["{$place}_other_en"] = $details["{$place}_other_kh"] = null;
            }
        }

        if (! array_filter([$details['student_code'], $details['en_surname'], $details['kh_surname'], $details['en_given_name'], $details['kh_given_name']])) {
            throw ValidationException::withMessages(['en_surname' => ['Enter at least a student ID or a name.']]);
        }

        // Student ID is unique among certificate records. Compared exactly as typed: no zero-padding changes.
        if (! $forPreview && $details['student_code'] !== null && ($existing = $this->findByCode($details['student_code'], $current?->id))) {
            throw new \Illuminate\Http\Exceptions\HttpResponseException(response()->json([
                'message' => 'This Student ID already has a certificate record.',
                'errors' => ['student_code' => ['This Student ID already has a certificate record.']],
                'code' => 'duplicate_student_code',
                'existing' => $this->brief($existing),
            ], 422));
        }

        $extras = [];
        if (isset($data['paid_semesters'])) {
            $extras['paid_semesters'] = array_values(array_unique(array_map('intval', $data['paid_semesters'])));
            sort($extras['paid_semesters']);
        }
        if (array_key_exists('transferred_from', $data)) {
            $years = [];
            foreach ($data['transferred_from'] ?? [] as $year => $name) {
                $name = trim((string) $name);
                if ($name === '') {
                    continue;
                }
                if (! is_numeric($year) || $year < 1 || $year > intdiv($max, 2)) {
                    throw ValidationException::withMessages(['transferred_from' => ["Year {$year} does not exist for this degree."]]);
                }
                $years[(int) $year] = $name;
            }
            ksort($years);
            $extras['transferred_from'] = $years ?: null;
        }
        // Scores of a transferred year are never saved or printed; rows already saved are left alone, not deleted.
        $transferredYears = array_keys($extras['transferred_from'] ?? ($current?->transfers() ?? []));

        foreach (['in_register_in', 'in_register_out'] as $flag) {
            if (isset($data[$flag])) {
                $extras[$flag] = (bool) $data[$flag];
            }
        }

        $semesters = [];
        // validated() fills nested arrays rule by rule, so rows that have an "id" come before rows that do not.
        // Sort by the index the browser sent: the order of the rows IS the print order.
        $sent = $data['semesters'] ?? [];
        ksort($sent);
        foreach ($sent as $no => $rows) {
            ksort($rows);
            if (! is_numeric($no) || $no < 1 || $no > $max) {
                throw ValidationException::withMessages(['semesters' => ["Semester {$no} does not exist for this degree."]]);
            }
            if (in_array((int) ceil($no / 2), $transferredYears, true)) {
                continue;
            }
            foreach (array_values($rows) as $i => $row) {
                $field = "semesters.{$no}.{$i}";
                if (($row['score'] ?? null) !== null && ($row['special_code'] ?? null)) {
                    throw ValidationException::withMessages(["{$field}.score" => ['Enter a score or a special code, not both.']]);
                }
                if (! empty($row['is_special']) && ! in_array((int) $no, config('students.grading.special_semesters'), true)) {
                    throw ValidationException::withMessages(["{$field}.is_special" => ['Internship, thesis, report and practicum rows are only in Year 4.']]);
                }
                $semesters[(int) $no][] = $row;
            }
            $semesters[(int) $no] ??= [];
        }

        return ['details' => $details, 'extras' => $extras, 'semesters' => $semesters];
    }

    private function findByCode(string $code, ?int $ignoreId): ?CertificateRecord
    {
        return CertificateRecord::query()->where('student_code', trim($code))->when($ignoreId, fn ($q) => $q->whereKeyNot($ignoreId))->first();
    }

    private function brief(CertificateRecord $r): array
    {
        return ['id' => $r->id, 'student_code' => $r->student_code, 'name' => trim($r->en_surname.' '.$r->en_given_name) ?: trim($r->kh_surname.' '.$r->kh_given_name)];
    }

    /** What the list needs. */
    private function present(CertificateRecord $r): array
    {
        $birth = $r->placeOfBirth();
        $address = $r->currentAddress();

        return [
            'id' => $r->id,
            ...$r->only(CertificateRecord::FIELDS),
            // Printed text (the one display rule), and the old typed text for records still waiting for a choice.
            'place_of_birth_en' => $birth['en'] ?? null, 'place_of_birth_kh' => $birth['kh'] ?? null,
            'current_address_en' => $address['en'] ?? null, 'current_address_kh' => $address['kh'] ?? null,
            'place_of_birth_was' => $birth ? null : ($r->place_of_birth_en ?: $r->place_of_birth_kh),
            'current_address_was' => $address ? null : ($r->current_address_en ?: $r->current_address_kh),
            'date_of_birth' => $r->date_of_birth?->toDateString(),
            'exam_date' => $r->exam_date?->toDateString(),
            'degree_kind' => $r->kind(),
            'degree_label' => $r->degreeLabel(),
            'missing' => array_keys($r->missingDetails()),
            'in_register_in' => $r->in_register_in,
            'in_register_out' => $r->in_register_out,
            'created_at' => $r->created_at?->toIso8601String(),
            'updated_at' => $r->updated_at?->toIso8601String(),
        ];
    }

    /** One record with everything the page shows. */
    private function presentFull(CertificateRecord $r): array
    {
        return [
            ...$this->present($r),
            'issued_one_time' => $this->oneTime->issuedFor($r),
            'paid_semesters' => array_values($r->paid_semesters ?? []),
            'transferred_from' => (object) $r->transfers(),
            'semesters' => $this->data->present($r),
            'calc' => $this->presentCalc($this->data->evaluate($r)),
            // Read-only preview for Take number (Status Certification): the Khmer major and academic year the paper will print.
            'status_hints' => $this->status->hints($r),
            'letters' => Letter::query()->where('certificate_record_id', $r->id)->orderByDesc('year')->orderByDesc('number')->get()
                ->map(fn (Letter $l) => [
                    'id' => $l->id, 'reference' => $l->reference(), 'letter_type' => $l->letter_type, 'copy_of_type' => $l->copy_of_type,
                    'status' => $l->status, 'issue_date' => $l->issue_date?->toDateString(),
                ])->all(),
            'letter_types' => LookupOption::where('type', 'letter_type')->pluck('name_en', 'code')->all(),
        ];
    }

    private function presentCalc(array $eval): array
    {
        return [
            'paid_through' => $eval['paid_through'],
            'scored_through' => $eval['scored_through'],
            'missing' => $eval['missing'],
            'documents' => $eval['documents'],
            'semesters' => array_values($eval['summary']['semesters']),
            'cumulative' => $eval['summary']['cumulative'],
            'letters' => $eval['letters'] ?? null,
        ];
    }
}
