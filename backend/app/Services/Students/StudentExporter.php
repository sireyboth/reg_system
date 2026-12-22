<?php

namespace App\Services\Students;

use App\Models\LookupOption;
use App\Models\Student;
use App\Models\StudentTermRecord;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Database\Eloquent\Builder;

/**
 * Writes students to .xlsx in the registration office's sheet layout (StudentSheet), so an exported
 * file can be edited and imported again. Streams in chunks: memory stays flat for any number of rows.
 */
class StudentExporter
{
    private const ROMAN = [1 => 'I', 2 => 'II', 3 => 'III', 4 => 'IV', 5 => 'V', 6 => 'VI'];

    /** @var array<string, array<string, string>> option type => code => name */
    private array $optionNames = [];

    /** Writes the students matched by $query (null = header only, i.e. the import template). */
    public function write(?Builder $query, string $path): int
    {
        $this->optionNames = LookupOption::query()->get(['type', 'code', 'name_en'])
            ->groupBy('type')->map(fn ($options) => $options->pluck('name_en', 'code')->all())->all();

        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        // The header stays row 1 and the columns keep their order: an exported file is imported back as is.
        $sheet = ExcelSheet::first($writer, 'Students')->header(array_keys(StudentSheet::columns()));

        $count = 0;
        $query?->with([
            ...Student::LIST_RELATIONS,
            'absentOption', 'paidOption', 'accountApprovalOption', 'previousEducation', 'transfer.newMajor',
            'termRecords', 'scholarships',
        ])->chunkById(500, function ($students) use ($sheet, &$count) {
            foreach ($students as $student) {
                $sheet->row($this->values($student, ++$count));
            }
        });

        $sheet->finish();
        $writer->close();

        return $count;
    }

    private function values(Student $s, int $rowNo): array
    {
        $edu = $s->previousEducation;
        $transfer = $s->transfer;
        $scholarship = $s->scholarships->first();
        $label = fn (string $list, ?string $value, string $lang = 'en') => $value === null ? null : (config("students.{$list}.{$value}.{$lang}") ?? $value);

        // Latest record per semester (a repeated semester has more than one).
        $terms = $s->termRecords->keyBy(fn (StudentTermRecord $t) => "Y{$t->year_level}S{$t->semester}");

        $values = [
            'row_no' => $rowNo,
            'batch' => $s->batch?->code ?? $s->batch?->name_en,
            'name_kh' => $s->name_kh,
            'name_en' => $s->name_en,
            'gender' => $s->gender,
            // Always text: as a number Excel drops the leading zeros (0022909 -> 22909), and the exported
            // file would no longer match its own students when it is imported back in update mode.
            'student_code' => $s->student_code,
            'date_of_birth' => $s->date_of_birth?->toDateString(),
            'age' => $s->age(),
            'degree_type' => $s->degreeType?->name_en,
            'shift' => $s->shift?->name_en,
            'faculty' => $s->major?->faculty?->name_en,
            'major' => $s->major?->name_en,
            'nationality' => $s->nationality,
            'campus' => $s->campus?->name_en,
            'phone' => $s->phone,
            'father_phone' => $s->father_phone,
            'mother_phone' => $s->mother_phone,
            'class_group' => $s->classGroup?->code ?? $s->classGroup?->name_en,
            'intake' => $s->intake?->code ?? $s->intake?->name_en,
            'status' => $s->status ? ($this->optionNames['student_status'][$s->status] ?? $s->status) : null,
            'registered_at' => $s->registered_at?->toDateString(),
            'absent' => $s->absentOption?->name_en,
            'paid_from_acc' => $s->paidOption?->name_en,
            'transfer_from_school' => $transfer?->from_school,
            'transfer_old_major' => $transfer?->old_major,
            'transfer_new_major' => $transfer?->newMajor?->name_en,
            'transfer_entry_year' => $transfer?->entry_year_level,
            'transfer_entry_semester' => $transfer?->entry_semester,
            'high_school' => $edu?->high_school,
            'track' => $label('high_school_tracks', $edu?->track, 'kh'),
            'exam_result' => $label('exam_results', $edu?->exam_result),
            'exam_year' => $edu?->exam_year,
            'certificate_no' => $edu?->certificate_no,
            'grade' => $edu?->grade,
            'overall_score' => $edu?->overall_score,
            'place_of_birth' => $s->place_of_birth,
            'address' => $s->address,
            'en_surname' => $s->en_surname,
            'en_given_name' => $s->en_given_name,
            'kh_surname' => $s->kh_surname,
            'kh_given_name' => $s->kh_given_name,
            'place_of_birth_en' => $s->place_of_birth_en,
            'place_of_birth_kh' => $s->place_of_birth_kh,
            'current_address_en' => $s->current_address_en,
            'current_address_kh' => $s->current_address_kh,
            'academic_year' => $s->academic_year,
            'occupation' => $s->occupation,
            'marital_status' => $label('marital_statuses', $s->marital_status),
            'scholarship_ministry' => $scholarship?->source === 'ministry' ? $scholarship->discount : null,
            'scholarship_samdech' => $scholarship?->source === 'samdech' ? $scholarship->discount : null,
            'scholarship_school' => in_array($scholarship?->source, ['school', 'other'], true) ? $scholarship->discount : null,
            'scholarship_type' => $scholarship?->scholarship_type,
            'scholarship_year' => self::ROMAN[$scholarship?->year_level] ?? null,
            'scholarship_semester' => self::ROMAN[$scholarship?->semester] ?? null,
            'account_approval' => $s->accountApprovalOption?->name_en,
            'account_approved_at' => $s->account_approved_at?->toDateString(),
            'note' => $s->note,
        ];

        foreach (StudentSheet::terms() as $term) {
            $record = $terms->get($term);
            $values["term_status:{$term}"] = $record ? ($this->optionNames['term_status'][$record->status] ?? $record->status) : null;
            $values["term_date:{$term}"] = $record?->registered_at?->format('Y-m-d H:i');
        }

        // Same order as the header row.
        return array_map(fn (string $field) => $values[$field] ?? null, array_values(StudentSheet::columns()));
    }
}
