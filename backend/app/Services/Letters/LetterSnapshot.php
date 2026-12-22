<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;

/**
 * The person's details as they are printed on a letter.
 *
 * values() reads the certificate record at the moment the number is taken; those values are stored on the letter as
 * its snapshot. Nothing is written back to the record, and a later edit of the record never changes a letter that
 * already has its number.
 */
class LetterSnapshot
{
    /** Required to take a number for a certificate letter: key => label. */
    public const REQUIRED = CertificateRecord::REQUIRED;

    /** The record columns copied as they are into the snapshot. */
    private const COPIED = [
        'student_code', 'en_surname', 'en_given_name', 'kh_surname', 'kh_given_name', 'gender', 'nationality',
        'batch', 'major', 'academic_year',
    ];

    public function values(CertificateRecord $record): array
    {
        $values = [];
        foreach (self::COPIED as $field) {
            $values[$field] = $this->clean($record->{$field});
        }
        $values['date_of_birth'] = $record->date_of_birth?->toDateString();
        // The PRINTED text (province display rule or the typed Other text), not the province id: renaming a
        // province later must not change a letter that already has its number.
        foreach (['place_of_birth' => $record->placeOfBirth(), 'current_address' => $record->currentAddress()] as $key => $text) {
            $values[$key] = $text['en'] ?? null;
            $values["{$key}_en"] = $text['en'] ?? null;
            $values["{$key}_kh"] = $text['kh'] ?? null;
        }
        // Only "Associate" or "Bachelor": a free-text degree counts as not set.
        $values['degree'] = $record->degreeLabel();

        return $values;
    }

    /** Required fields still empty: key => label. */
    public function missing(array $values): array
    {
        return array_filter(self::REQUIRED, fn (string $label, string $key) => ($values[$key] ?? null) === null, ARRAY_FILTER_USE_BOTH);
    }

    /** The letter's snap_* columns, and the English name used as its recipient. */
    public function columns(array $v): array
    {
        $english = trim(($v['en_surname'] ?? '').' '.($v['en_given_name'] ?? ''));
        $khmer = trim(($v['kh_surname'] ?? '').' '.($v['kh_given_name'] ?? ''));

        return [
            'recipient' => $english !== '' ? $english : null,
            'snap_name_kh' => $khmer !== '' ? $khmer : null,
            'snap_en_surname' => $v['en_surname'], 'snap_en_given_name' => $v['en_given_name'],
            'snap_kh_surname' => $v['kh_surname'], 'snap_kh_given_name' => $v['kh_given_name'],
            'snap_sex' => $v['gender'], 'snap_student_code' => $v['student_code'], 'snap_batch' => $v['batch'],
            'snap_major' => $v['major'], 'snap_major_kh' => null, 'snap_faculty' => null, 'snap_phone' => null,
            'snap_date_of_birth' => $v['date_of_birth'],
            'snap_place_of_birth_en' => $v['place_of_birth_en'], 'snap_place_of_birth_kh' => $v['place_of_birth_kh'],
            'snap_current_address_en' => $v['current_address_en'], 'snap_current_address_kh' => $v['current_address_kh'],
            'snap_academic_year' => $v['academic_year'], 'snap_nationality' => $v['nationality'], 'snap_degree' => $v['degree'],
        ];
    }

    private function clean(mixed $value): ?string
    {
        $text = is_string($value) ? trim($value) : ($value === null ? null : (string) $value);

        return $text === '' ? null : $text;
    }
}
