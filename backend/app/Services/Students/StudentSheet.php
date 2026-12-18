<?php

namespace App\Services\Students;

/**
 * The student Excel layout: one row per student registration, columns in the order of the
 * registration office's sheet. Used by both the import (to find columns) and the export.
 *
 * The original sheet repeats Y1S1...Y5S2 twice (semester status, then semester register date)
 * and leaves a few headers blank. The export names those columns; the import accepts both.
 */
class StudentSheet
{
    /**
     * Export header => field key. Order is the column order.
     *
     * @return array<string, string>
     */
    public static function columns(): array
    {
        $columns = [
            'N.O' => 'row_no',
            'Batch' => 'batch',
            'Khmer Name' => 'name_kh',
            'English Name' => 'name_en',
            'Sex' => 'gender',
            'ID' => 'student_code',
            'Date of Birth' => 'date_of_birth',
            'Age' => 'age',
            'Degree Type' => 'degree_type',
            'Shift' => 'shift',
            'Faculty' => 'faculty',
            'Majors / Skills' => 'major',
            'Nationality' => 'nationality',
            'Campus' => 'campus',
            'Personal' => 'phone',
            'Father' => 'father_phone',
            'Mother' => 'mother_phone',
        ];

        foreach (self::terms() as $term) {
            $columns[$term] = "term_status:{$term}";
        }

        $columns += [
            'GROUP' => 'class_group',
            'Intake' => 'intake',
            'Status' => 'status',
        ];

        foreach (self::terms() as $term) {
            $columns["{$term} Date"] = "term_date:{$term}";
        }

        return $columns + [
            'Date Register' => 'registered_at',
            'Absent' => 'absent',
            'PAID From ACC' => 'paid_from_acc',
            'មកពីសាលា' => 'transfer_from_school',
            'ជំនាញចាស់' => 'transfer_old_major',
            'ជំនាញថ្មី' => 'transfer_new_major',
            'ឆ្នាំទី' => 'transfer_entry_year',
            'ឆមាសទី' => 'transfer_entry_semester',
            'មកពីវិទ្យាល័យ' => 'high_school',
            'ប្រភេទថ្នាក់' => 'track',
            'លទ្ធផលជាប់/ធ្លាក់' => 'exam_result',
            'ឆ្នាំ' => 'exam_year',
            'លេខសញ្ញាបត្រ' => 'certificate_no',
            'និន្ទេស' => 'grade',
            'លំដាប់ពិន្ទុរួម' => 'overall_score',
            'ទីកន្លែងកំណើត' => 'place_of_birth',
            'អាសយដ្ឋាន' => 'address',
            'មុខរបរនិស្សិត' => 'occupation',
            'ស្ថានភាពគ្រួសារ' => 'marital_status',
            'ក្រសួង' => 'scholarship_ministry',
            'សម្តេច' => 'scholarship_samdech',
            'សាលា' => 'scholarship_school',
            'Scholarship Type' => 'scholarship_type',
            'Year' => 'scholarship_year',
            'Semester' => 'scholarship_semester',
            // Printed on certificates and transcripts (Outgoing Letters).
            'English Surname' => 'en_surname',
            'English Given Name' => 'en_given_name',
            'Khmer Surname' => 'kh_surname',
            'Khmer Given Name' => 'kh_given_name',
            'Place of Birth (EN)' => 'place_of_birth_en',
            'Place of Birth (KH)' => 'place_of_birth_kh',
            'Current Address (EN)' => 'current_address_en',
            'Current Address (KH)' => 'current_address_kh',
            'Academic Year' => 'academic_year',
            // Accounting's approval of a dropout / deferral / move / out / graduation, then its date.
            'Account Approved Dro/Deff/Move/Out/Graduate' => 'account_approval',
            'Account Approved Date' => 'account_approved_at',
            'All infor. of st. take note in this column.' => 'note',
        ];
    }

    /** @return list<string> Y1S1 ... Y5S2 */
    public static function terms(): array
    {
        $terms = [];
        for ($year = 1; $year <= config('students.sheet_year_levels'); $year++) {
            for ($semester = 1; $semester <= config('students.semesters_per_year'); $semester++) {
                $terms[] = "Y{$year}S{$semester}";
            }
        }

        return $terms;
    }

    /**
     * Maps a header row to field keys by column index. Handles the original sheet's quirks:
     * the second Y1S1...Y5S2 set is the register dates, and blank headers take their meaning
     * from the column before them.
     *
     * @param  list<mixed>  $headers
     * @return array<int, string> column index => field key
     */
    public static function mapHeaders(array $headers): array
    {
        $lookup = [];
        foreach (self::columns() as $header => $field) {
            $lookup[self::normalizeHeader($header)] = $field;
        }
        // Accepted alternative spellings.
        $lookup += [
            'major' => 'major', 'majors' => 'major', 'student id' => 'student_code',
            'note' => 'note', 'notes' => 'note', 'phone' => 'phone', 'group' => 'class_group',
            'approved dated' => 'account_approval', 'account approved' => 'account_approval',
            'approved date' => 'account_approved_at',
        ];

        $map = [];
        $seen = [];
        $previous = null;

        foreach ($headers as $index => $raw) {
            $name = self::normalizeHeader((string) $raw);
            $field = null;

            if ($name === '') {
                // Blank header: meaning depends on the named column before it.
                $field = match ($previous) {
                    'scholarship_school' => 'scholarship_type',
                    'account_approval' => 'account_approved_at',
                    'note' => 'note_extra',
                    default => null,
                };
            } elseif (isset($lookup[$name])) {
                $field = $lookup[$name];
                // Second "Y1S1" column = the register date of that semester.
                if (str_starts_with($field, 'term_status:') && isset($seen[$field])) {
                    $field = 'term_date:'.substr($field, strlen('term_status:'));
                }
            }

            if ($field !== null && ! isset($seen[$field])) {
                $map[$index] = $field;
                $seen[$field] = true;
            }
            if ($name !== '') {
                $previous = $field;
            }
        }

        return $map;
    }

    /** Lower case, zero-width characters and all whitespace removed (Khmer headers wrap in Excel). */
    public static function normalizeHeader(string $header): string
    {
        $header = str_replace(["\u{200B}", "\u{200C}", "\u{200D}", "\u{FEFF}"], '', $header);
        $header = preg_replace('/\s+/u', ' ', trim($header));
        $header = mb_strtolower($header);

        // Khmer headers are matched without spaces ("លំដាប់ពិន្ទុ រួម" == "លំដាប់ពិន្ទុរួម").
        return preg_match('/\p{Khmer}/u', $header) ? str_replace(' ', '', $header) : $header;
    }
}
