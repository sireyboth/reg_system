<?php

namespace App\Http\Controllers\Setup;

use App\Http\Controllers\Controller;
use App\Models\Batch;
use App\Models\CurriculumSubject;
use App\Models\DegreeType;
use App\Services\Setup\SubjectImporter;
use Illuminate\Database\QueryException;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Academic Setup > Subjects: /api/curriculum-subjects. Always listed by display_order, never by code.
 */
class CurriculumSubjectController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'major_id' => ['nullable', 'integer'],
            'degree_type_id' => ['nullable', 'integer'],
            'semester' => ['nullable', 'string', 'max:4'],
        ]);

        $items = CurriculumSubject::query()
            ->with('major:id,code,name_en', 'degreeType:id,code,name_en', 'fromBatch:id,code,name_en', 'toBatch:id,code,name_en')
            ->when($filters['search'] ?? null, fn ($q, $s) => $q->where(fn ($q) => $q
                ->where('name_en', 'like', "%{$s}%")->orWhere('name_kh', 'like', "%{$s}%")->orWhere('code', 'like', "%{$s}%")))
            ->when($filters['major_id'] ?? null, fn ($q, $v) => $q->where('major_id', $v))
            ->when($filters['degree_type_id'] ?? null, fn ($q, $v) => $q->where('degree_type_id', $v))
            ->when($filters['semester'] ?? null, fn ($q, $v) => $q->where('semester', strtoupper($v)))
            ->ordered()
            ->get();

        return response()->json(['data' => $items]);
    }

    public function store(Request $request): JsonResponse
    {
        $item = CurriculumSubject::create($this->validated($request));

        return response()->json(['data' => $item->fresh()], 201);
    }

    public function update(Request $request, int $id): JsonResponse
    {
        $item = CurriculumSubject::findOrFail($id);
        $item->update($this->validated($request, $item));

        return response()->json(['data' => $item->fresh()]);
    }

    public function destroy(int $id): JsonResponse
    {
        $item = CurriculumSubject::findOrFail($id);

        try {
            $item->delete();
        } catch (QueryException) {
            // Foreign keys stop deleting a subject that students already have results for.
            abort(422, 'Students have results for this subject and it cannot be deleted. Mark it inactive instead.');
        }

        return response()->json(['message' => 'Deleted.']);
    }

    public function import(Request $request, SubjectImporter $importer): JsonResponse
    {
        $request->validate([
            'file' => ['required', 'file', 'max:10240', 'mimes:xlsx,csv,txt'],
            'dry_run' => ['sometimes', 'boolean'],
        ]);

        $file = $request->file('file');
        $report = $importer->import($file->getRealPath(), $file->getClientOriginalExtension(), $request->boolean('dry_run'));

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }

    /** CSV with the import's columns (and an example row) to fill in. */
    public function template(): StreamedResponse
    {
        return response()->streamDownload(function () {
            $out = fopen('php://output', 'w');
            fwrite($out, "\xEF\xBB\xBF"); // BOM: Excel shows Khmer correctly
            fputcsv($out, SubjectImporter::TEMPLATE_HEADERS);
            fputcsv($out, ['CS101', 'Programming I', 'សរសេរកម្មវិធី១', 'CS', 'Bachelor', 'Y1S1', 1, 3, 'No', '', '', 'Yes']);
            fclose($out);
        }, 'subjects-template.csv', ['Content-Type' => 'text/csv']);
    }

    private function validated(Request $request, ?CurriculumSubject $item = null): array
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:30'],
            'name_en' => ['required', 'string', 'max:255'],
            'name_kh' => ['nullable', 'string', 'max:255'],
            'major_id' => ['required', 'integer', 'exists:majors,id'],
            'degree_type_id' => ['required', 'integer', 'exists:degree_types,id'],
            'semester' => ['required', 'string', 'regex:/^Y[1-4]S[12]$/i'],
            'display_order' => ['nullable', 'integer', 'min:0', 'max:65000'],
            'credits' => ['nullable', 'numeric', 'between:0,30'],
            'is_special' => ['sometimes', 'boolean'],
            'from_batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'to_batch_id' => ['nullable', 'integer', 'exists:batches,id'],
            'is_active' => ['sometimes', 'boolean'],
        ]);

        $data['semester'] = strtoupper($data['semester']);
        // Stored beside the label so the list can be ordered and "through N" counted with plain numbers.
        $data['semester_no'] = CurriculumSubject::semesterNo($data['semester']);
        $data['credits'] ??= config('students.grading.default_credits');
        $data['is_special'] ??= false;
        $data['code'] = trim($data['code']);

        $this->checkRules($data, $item);

        // New subjects go to the end of their semester unless an order is typed.
        $data['display_order'] ??= $item?->display_order ?? 1 + (int) CurriculumSubject::query()
            ->where('major_id', $data['major_id'])->where('degree_type_id', $data['degree_type_id'])
            ->where('semester_no', $data['semester_no'])->max('display_order');

        return $data;
    }

    /** Rules shared by the form and the Excel import (SubjectImporter calls it too). */
    public static function businessErrors(array $data, ?int $ignoreId = null): array
    {
        $errors = [];

        // Internship / thesis / report / practicum only exist in Y4 (semesters 7 and 8).
        if (! empty($data['is_special']) && ! in_array($data['semester_no'], config('students.grading.special_semesters'), true)) {
            $errors['is_special'] = 'A special subject (internship, thesis, report, practicum) can only be in Y4S1 or Y4S2.';
        }

        // A degree cannot have subjects after its last semester (Associate: 2 years = Y2S2).
        $years = DegreeType::whereKey($data['degree_type_id'])->value('duration_years');
        if ($years && $data['semester_no'] > $years * config('students.semesters_per_year')) {
            $errors['semester'] = "This degree lasts {$years} years, so it has no semester {$data['semester']}.";
        }

        $from = $data['from_batch_id'] ?? null;
        $to = $data['to_batch_id'] ?? null;
        if ($from && $to) {
            $years = Batch::whereIn('id', [$from, $to])->pluck('start_year', 'id');
            if ($years[$from] && $years[$to] && $years[$from] > $years[$to]) {
                $errors['to_batch_id'] = 'The last batch cannot be earlier than the first batch.';
            }
        }

        // The same code may repeat only for a different curriculum version (another first batch).
        $duplicate = CurriculumSubject::query()
            ->when($ignoreId, fn ($q) => $q->whereKeyNot($ignoreId))
            ->where('code', $data['code'])->where('major_id', $data['major_id'])->where('degree_type_id', $data['degree_type_id'])
            ->when($from, fn ($q) => $q->where('from_batch_id', $from), fn ($q) => $q->whereNull('from_batch_id'))
            ->exists();
        if ($duplicate) {
            $errors['code'] = 'This major and degree already has a subject with this code (for the same first batch).';
        }

        return $errors;
    }

    private function checkRules(array $data, ?CurriculumSubject $item): void
    {
        $errors = self::businessErrors($data, $item?->id);
        if ($errors) {
            throw ValidationException::withMessages(array_map(fn ($m) => [$m], $errors));
        }
    }
}
