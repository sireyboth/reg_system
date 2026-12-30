<?php

namespace App\Services\Certificates;

use App\Models\CertificateRecord;
use App\Models\CurriculumSubject;

/**
 * Which documents a certificate record may be printed for ("Can print"), and why not. This is the ONE place the
 * rule lives: the Certificates page shows it, and letters and printing can call it later.
 *
 * Every document needs all required student details (the degree first: "Set the degree"), then its own rules:
 *  - Transcript: ចូល ticked; prints Y1S1 up to the smaller of paid_through and scored_through (at least 1).
 *  - Status Certification: ចូល ticked; no score check. It confirms the semester the student is in, so year N is
 *    allowed once everything up to Semester I of that year is paid (paid_through >= 2N-1). It certifies up to
 *    min(paid_through, 2N): a student paid through Y2S1 gets Year 2 (Y2S1).
 *  - Foundation: never for Associate (school and Ministry policy); otherwise ចូល ticked; paid_through and scored_through both at least 2.
 *  - Pro. Certificate-AA / BA: ចេញ ticked, on a record of that degree; every semester paid AND passed.
 *  - Original Certificate: Bachelor only, the rule of Pro. Certificate-BA plus ចូល ticked, for every batch (registrar).
 */
class CertificateEligibility
{
    public function __construct(private CertificateScores $scores) {}

    /**
     * @param  array{details: array, paid_semesters: ?array, transferred_years?: list<int>, in_register_in: bool, in_register_out: bool, rows: array<int, list<array>>}  $data
     * @return array{missing: array, paid_through: int, scored_through: int, documents: list<array>, summary: array}
     */
    public function evaluate(array $data): array
    {
        $details = $data['details'];
        $kind = CertificateRecord::degreeKind($details['degree'] ?? null);
        // A transferred year was done and paid at another school: it counts as paid and scored here, and its rows
        // (if any were typed before the transfer was set) are ignored.
        $transferred = [];
        foreach ($data['transferred_years'] ?? [] as $year) {
            array_push($transferred, $year * 2 - 1, $year * 2);
        }
        $summary = $this->scores->summarize(array_diff_key($data['rows'], array_flip($transferred)), $transferred);
        $paid = $this->scores->paidThrough([...($data['paid_semesters'] ?? []), ...$transferred]);
        $scored = $summary['scored_through'];
        $max = $this->scores->maxSemester($details['degree'] ?? null);

        // Details come first: the degree gets its own wording, the rest are listed together.
        $missing = CertificateRecord::missingFrom($details);
        $detailReasons = [];
        if (isset($missing['degree'])) {
            $detailReasons[] = 'Set the degree';
        }
        $others = array_values(array_diff_key($missing, ['degree' => 1]));
        if ($others) {
            $detailReasons[] = 'Missing details: '.implode(', ', $others);
        }

        $inRegister = fn (string $reason) => $data['in_register_in'] ? [] : [$reason];
        $documents = [];

        // Transcript
        $through = min($paid, $scored, $max);
        $reasons = [...$detailReasons, ...$inRegister('Tick គល់បញ្ជីចូល'), ...($through < 1 ? [$this->nothingToPrint($paid, $scored)] : [])];
        $documents[] = $this->document('transcript', 'Transcript', $reasons, $through >= 1 ? 'Transcript up to '.CurriculumSubject::semesterLabel($through) : null, ['through' => $through]);

        // Status Certification, one answer per academic year
        $years = [];
        for ($year = 1; $year <= intdiv($max, 2); $year++) {
            $firstSemester = $year * 2 - 1;
            $paidYear = $paid >= $firstSemester;
            // The first unpaid semester is the reason: Y3S1 for a Y3 student, or an earlier gap.
            $paidReason = $paidYear ? [] : [CurriculumSubject::semesterLabel($paid + 1).' not paid'];
            $yearReasons = [...$detailReasons, ...$inRegister('Tick គល់បញ្ជីចូល'), ...$paidReason];
            $through = $paidYear ? min($paid, $year * 2) : null;
            $years[] = [
                'year' => $year,
                'allowed' => $yearReasons === [],
                'reasons' => $yearReasons,
                'through' => $through,
                'through_label' => $through ? CurriculumSubject::semesterLabel($through) : null,
            ];
        }
        $allowed = array_values(array_filter($years, fn ($y) => $y['allowed']));
        $allowedText = implode(', ', array_map(fn ($y) => "{$y['year']} ({$y['through_label']})", $allowed));
        $documents[] = [
            ...$this->document('status_certification', 'Status Certification', $allowed ? [] : ($years[0]['reasons'] ?? $detailReasons), $allowed ? 'Years '.$allowedText : null, []),
            'years' => $years,
        ];

        // Foundation
        $reasons = [...$detailReasons, ...$inRegister('Tick គល់បញ្ជីចូល')];
        // School and Ministry policy: there is no Foundation Certificate for Associate students, whatever they paid or passed.
        if ($kind === 'associate') {
            $reasons[] = 'No Foundation for Associate students (school and Ministry policy)';
        }
        if ($paid < 2) {
            $reasons[] = 'Y1S1 and Y1S2 must both be paid';
        }
        if ($scored < 2) {
            $reasons[] = 'Y1S1 and Y1S2 must both be passed';
        }
        $documents[] = $this->document('foundation', 'Foundation', $reasons, null, []);

        // Graduation certificates: each only for a record of its own degree.
        $graduation = [
            ['associate', 'pro_certificate_aa', 'Pro. Certificate-AA'],
            ['bachelor', 'pro_certificate_ba', 'Pro. Certificate-BA'],
            ['bachelor', 'original_certificate', 'Original Certificate'],
        ];
        foreach ($graduation as [$wanted, $key, $name]) {
            // Only the Original Certificate also asks for the in register.
            $reasons = $key === 'original_certificate' ? [...$detailReasons, ...$inRegister('Tick គល់បញ្ជីចូល')] : $detailReasons;
            if ($kind !== null && $kind !== $wanted) {
                $reasons[] = 'Only for '.config("students.certificates.degrees.{$wanted}.label").' records';
            } else {
                $label = CurriculumSubject::semesterLabel(config("students.certificates.degrees.{$wanted}.semesters"));
                $need = config("students.certificates.degrees.{$wanted}.semesters");
                if (! $data['in_register_out']) {
                    $reasons[] = 'Tick គល់បញ្ជីចេញ';
                }
                if ($kind === $wanted) {
                    $reasons = [...$reasons, ...($paid < $need ? ["Y1S1 to {$label} must all be paid"] : []), ...($summary['passed_through'] < $need ? ["Y1S1 to {$label} must all be passed"] : [])];
                } elseif ($kind === null) {
                    $reasons[] = 'Y1S1 to '.$label.' must all be paid and passed';
                }
            }
            $documents[] = $this->document($key, $name, array_values(array_unique($reasons)), null, []);
        }

        return ['missing' => $missing, 'paid_through' => $paid, 'scored_through' => $scored, 'documents' => $documents, 'summary' => $summary];
    }

    private function nothingToPrint(int $paid, int $scored): string
    {
        return match (true) {
            $paid < 1 => 'Y1S1 is not paid',
            $scored < 1 => 'Y1S1 is not passed',
            default => 'Nothing to print yet',
        };
    }

    private function document(string $key, string $name, array $reasons, ?string $detail, array $extra): array
    {
        return ['key' => $key, 'name' => $name, 'allowed' => $reasons === [], 'reasons' => $reasons, 'detail' => $detail, ...$extra];
    }
}
