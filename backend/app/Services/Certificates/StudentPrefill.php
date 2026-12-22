<?php

namespace App\Services\Certificates;

use App\Models\CertificateRecord;
use App\Models\Province;
use App\Models\Student;

/**
 * Details for a NEW certificate record, read from the student already in the system (current batches).
 * Deliberately NOT included: academic year, payments, scores and the two registers. The registrar types those from
 * the school's own papers, so a wrong guess here would print on a certificate.
 *
 * Nothing is saved: the form shows the values and staff check them before saving.
 */
class StudentPrefill
{
    /** @return array<string, mixed>|null null when no student has this ID (older batches are typed by hand) */
    public function forCode(string $code): ?array
    {
        // Same ID in another major or batch is a separate registration: the latest one is the student's current one.
        $student = Student::query()
            ->with(['batch', 'major', 'degreeType'])
            ->where('student_code', trim($code))
            ->latest('id')
            ->first();

        if (! $student) {
            return null;
        }

        [$enSurname, $enGiven] = $this->names($student->en_surname, $student->en_given_name, $student->name_en);
        [$khSurname, $khGiven] = $this->names($student->kh_surname, $student->kh_given_name, $student->name_kh);

        return [
            'en_surname' => $enSurname, 'en_given_name' => $enGiven,
            'kh_surname' => $khSurname, 'kh_given_name' => $khGiven,
            'gender' => in_array($student->gender, ['M', 'F'], true) ? $student->gender : null,
            'date_of_birth' => $student->date_of_birth?->toDateString(),
            'nationality' => $student->nationality,
            ...$this->place('place_of_birth', $student->place_of_birth_en, $student->place_of_birth_kh),
            ...$this->place('current_address', $student->current_address_en, $student->current_address_kh),
            'batch' => $student->batch?->code ?: $student->batch?->name_en,
            'major' => $student->major?->name_en,
            'degree' => CertificateRecord::degreeKind($student->degreeType?->name_en)
                ? config('students.certificates.degrees.'.CertificateRecord::degreeKind($student->degreeType->name_en).'.label')
                : null,
        ];
    }

    /**
     * Surname and given name. The separate columns win; when only the full name is known it is split at the first
     * space (Khmer and English names both put the family name first). A one-word name stays whole as the surname's
     * missing half, so staff see the gap instead of a wrong guess.
     *
     * @return array{0: ?string, 1: ?string}
     */
    private function names(?string $surname, ?string $given, ?string $full): array
    {
        if (filled($surname) || filled($given)) {
            return [$surname, $given];
        }
        $parts = preg_split('/\s+/u', trim((string) $full), 2);

        return count($parts) === 2 ? [$parts[0], $parts[1]] : [null, null];
    }

    /**
     * A place from the student's free text: a province of Academic Setup when the text names one (by English or Khmer
     * name, with or without the "Province" / ខេត្ត prefix), otherwise "Other" with the student's own texts.
     *
     * @return array<string, mixed>
     */
    private function place(string $key, ?string $en, ?string $kh): array
    {
        $province = $this->findProvince($en, $kh);
        if ($province) {
            return ["{$key}_province_id" => $province->id, "{$key}_other_en" => null, "{$key}_other_kh" => null];
        }
        // "Other" needs both texts; with only one of them the place stays empty for staff to complete.
        $both = filled($en) && filled($kh);

        return ["{$key}_province_id" => null, "{$key}_other_en" => $both ? $en : null, "{$key}_other_kh" => $both ? $kh : null];
    }

    private function findProvince(?string $en, ?string $kh): ?Province
    {
        $en = mb_strtolower(trim((string) preg_replace('/\s*province$/i', '', trim((string) $en))));
        $kh = trim((string) preg_replace('/^(ខេត្ត|រាជធានី)\s*/u', '', trim((string) $kh)));

        return Province::query()->get()->first(
            fn (Province $p) => ($en !== '' && mb_strtolower($p->name_en) === $en) || ($kh !== '' && $p->name_kh === $kh),
        );
    }
}
