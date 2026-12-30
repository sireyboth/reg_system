<?php

namespace App\Http\Requests;

use App\Models\Student;
use App\Support\StudentCode;
use App\Support\StudentDuplicates;
use Illuminate\Foundation\Http\FormRequest;
use Illuminate\Validation\Rule;
use Illuminate\Validation\Validator;

/**
 * Create / update a student. The main identity and placement fields are required; everything
 * else may be left blank and filled in later.
 */
class StudentRequest extends FormRequest
{
    public function authorize(): bool
    {
        return true; // Route middleware checks the students.* permission.
    }

    public function rules(): array
    {
        $keys = fn (string $list) => array_keys(config("students.{$list}"));
        $code = fn (string $type) => Rule::exists('lookup_options', 'code')->where('type', $type);
        $option = fn (string $type) => Rule::exists('lookup_options', 'id')->where('type', $type);
        $maxYear = config('students.max_year_level');
        $maxSemester = config('students.semesters_per_year');

        return [
            // ---- Required ----
            'student_code' => ['required', 'string', 'max:30'],
            'batch_id' => ['required', 'integer', 'exists:batches,id'],
            'name_kh' => ['required', 'string', 'max:255'],
            'name_en' => ['required', 'string', 'max:255'],
            'gender' => ['required', Rule::in($keys('genders'))],
            'date_of_birth' => ['required', 'date', 'before:today'],
            'degree_type_id' => ['required', 'integer', 'exists:degree_types,id'],
            'shift_id' => ['required', 'integer', 'exists:shifts,id'],
            'major_id' => ['required', 'integer', 'exists:majors,id'],
            // A campus user can only place students in their own campuses.
            'campus_id' => ['required', 'integer', 'exists:campuses,id', ...(($campusIds = $this->user()?->campusIds()) === null ? [] : [Rule::in($campusIds)])],
            'intake_id' => ['required', 'integer', 'exists:intakes,id'],
            'status' => ['required', 'string', $code('student_status')],
            'registered_at' => ['required', 'date'],

            // ---- Optional ----
            'surname' => ['nullable', 'string', 'max:100'],
            'given_name' => ['nullable', 'string', 'max:100'],
            'class_group_id' => ['nullable', 'integer', 'exists:class_groups,id'],
            'nationality' => ['nullable', 'string', 'max:60'],
            'phone' => ['nullable', 'string', 'max:30'],
            'father_phone' => ['nullable', 'string', 'max:30'],
            'mother_phone' => ['nullable', 'string', 'max:30'],
            'parent_telegram' => ['nullable', 'string', 'max:40', Student::TELEGRAM_RULE],
            'place_of_birth' => ['nullable', 'string', 'max:255'],
            'en_surname' => ['nullable', 'string', 'max:100'],
            'en_given_name' => ['nullable', 'string', 'max:100'],
            'kh_surname' => ['nullable', 'string', 'max:100'],
            'kh_given_name' => ['nullable', 'string', 'max:100'],
            'place_of_birth_en' => ['nullable', 'string', 'max:255'],
            'place_of_birth_kh' => ['nullable', 'string', 'max:255'],
            'current_address_en' => ['nullable', 'string', 'max:1000'],
            'current_address_kh' => ['nullable', 'string', 'max:1000'],
            'academic_year' => ['nullable', 'string', 'max:20'],
            'address' => ['nullable', 'string', 'max:1000'],
            'occupation' => ['nullable', 'string', 'max:255'],
            'marital_status' => ['nullable', Rule::in($keys('marital_statuses'))],
            'absent_option_id' => ['nullable', 'integer', $option('absent')],
            'paid_option_id' => ['nullable', 'integer', $option('paid_from_acc')],
            'account_approval_option_id' => ['nullable', 'integer', $option('account_approval')],
            'account_approved_at' => ['nullable', 'date'],
            'note' => ['nullable', 'string', 'max:5000'],

            // Why the status changed (stored in the status history). Used on update.
            'status_reason' => ['nullable', 'string', 'max:255'],
            'status_effective_date' => ['nullable', 'date'],

            // Starting semester on create, e.g. Y1S1. Creates the first semester record.
            'year_level' => ['nullable', 'integer', "between:1,{$maxYear}"],
            'semester' => ['nullable', 'required_with:year_level', 'integer', "between:1,{$maxSemester}"],
            'academic_year_id' => ['nullable', 'integer', 'exists:academic_years,id'],
            'term_status' => ['nullable', 'string', $code('term_status')],

            // High school background
            'previous_education' => ['nullable', 'array'],
            'previous_education.high_school' => ['nullable', 'string', 'max:255'],
            'previous_education.track' => ['nullable', Rule::in($keys('high_school_tracks'))],
            'previous_education.exam_result' => ['nullable', Rule::in($keys('exam_results'))],
            'previous_education.exam_year' => ['nullable', 'integer', 'between:1950,2100'],
            'previous_education.certificate_no' => ['nullable', 'string', 'max:100'],
            'previous_education.grade' => ['nullable', Rule::in(config('students.exam_grades'))],
            'previous_education.overall_score' => ['nullable', 'string', 'max:30'],

            // Transfer from another school / major
            'transfer' => ['nullable', 'array'],
            'transfer.from_school' => ['nullable', 'string', 'max:255'],
            'transfer.old_major' => ['nullable', 'string', 'max:255'],
            'transfer.new_major_id' => ['nullable', 'integer', 'exists:majors,id'],
            'transfer.entry_year_level' => ['nullable', 'integer', "between:1,{$maxYear}"],
            'transfer.entry_semester' => ['nullable', 'integer', "between:1,{$maxSemester}"],
            'transfer.note' => ['nullable', 'string', 'max:255'],
        ];
    }

    /** Rule: one registration per Student ID + Major + Batch (see StudentDuplicates). */
    public function after(): array
    {
        return [
            function (Validator $validator) {
                if ($validator->errors()->hasAny(['student_code', 'major_id', 'batch_id'])) {
                    return;
                }

                $code = (string) $this->input('student_code');
                if (StudentCode::isTooShort($code) && $code !== $this->route('student')?->student_code) {
                    $validator->errors()->add('student_code', StudentCode::TOO_SHORT);

                    return;
                }

                $existing = StudentDuplicates::find(
                    $code,
                    (int) $this->input('major_id'),
                    (int) $this->input('batch_id'),
                    $this->route('student')?->id,
                );

                if ($existing) {
                    $validator->errors()->add('student_code', StudentDuplicates::message($existing));
                }
            },
        ];
    }

    protected function prepareForValidation(): void
    {
        if (is_string($this->input('student_code'))) {
            $this->merge(['student_code' => StudentCode::normalize($this->input('student_code'))]);
        }
    }

    public function attributes(): array
    {
        return [
            'student_code' => 'student ID',
            'name_kh' => 'Khmer name',
            'name_en' => 'English name',
            'given_name' => 'given name',
            'gender' => 'sex',
            'batch_id' => 'batch',
            'degree_type_id' => 'degree type',
            'shift_id' => 'shift',
            'major_id' => 'major',
            'campus_id' => 'campus',
            'intake_id' => 'intake',
            'registered_at' => 'register date',
            'class_group_id' => 'group',
            'absent_option_id' => 'absent',
            'paid_option_id' => 'PAID From ACC',
            'account_approval_option_id' => 'account approved',
            'account_approved_at' => 'account approved date',
        ];
    }
}
