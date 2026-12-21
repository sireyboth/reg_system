<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\Student;
use Illuminate\Support\Facades\DB;

/**
 * One-off helper behind `letters:link-certificate-records`: links letters that only have a student_id (taken before
 * letters moved to certificate records) to the certificate record with the SAME Student ID, compared exactly as typed.
 *
 * It never guesses. A letter stays unlinked, and is listed with the reason, when: the student row is gone, no record has
 * that ID, several do, the letter's major clearly differs from the record's, or linking would give one record two
 * live copies of the same one-time document. Letters already linked are never touched, so it is safe to run twice.
 */
class LetterRecordLinker
{
    public function __construct(private LetterRules $rules) {}

    /** @return array{link: list<array>, unmatched: list<array>} */
    public function plan(): array
    {
        $letters = Letter::withoutGlobalScopes()->whereNull('certificate_record_id')->whereNotNull('student_id')->orderBy('id')->get();
        if ($letters->isEmpty()) {
            return ['link' => [], 'unmatched' => []];
        }

        $students = Student::withoutGlobalScopes()->withTrashed()->with('major:id,name_en')->whereIn('id', $letters->pluck('student_id')->unique())->get()->keyBy('id');
        $records = CertificateRecord::query()->whereIn('student_code', $students->pluck('student_code')->filter()->unique())->get()->groupBy('student_code');

        $link = $unmatched = [];
        foreach ($letters as $letter) {
            $student = $students->get($letter->student_id);
            $code = $student?->student_code;
            $row = ['letter_id' => $letter->id, 'reference' => $letter->reference(), 'type' => $letter->letter_type, 'status' => $letter->status, 'student_code' => $code];

            $candidates = $code === null ? collect() : $records->get($code, collect());
            $major = $letter->snap_major ?? $student?->major?->name_en;
            $reason = match (true) {
                $student === null => 'the student row no longer exists',
                $candidates->isEmpty() => "no certificate record has Student ID {$code}",
                $candidates->count() > 1 => "several certificate records have Student ID {$code}",
                $this->majorDiffers($major, $candidates->first()->major) => "the letter's major ({$major}) differs from the record's ({$candidates->first()->major})",
                default => null,
            };

            if ($reason) {
                $unmatched[] = [...$row, 'reason' => $reason];
            } else {
                $link[] = [...$row, 'record_id' => $candidates->first()->id];
            }
        }

        return $this->dropConflicts($link, $unmatched);
    }

    /** Links what plan() found. Returns how many letters were linked. */
    public function apply(array $plan): int
    {
        $linked = 0;
        DB::transaction(function () use ($plan, &$linked) {
            foreach (collect($plan['link'])->groupBy('record_id') as $recordId => $rows) {
                // whereNull again: a letter linked meanwhile is left alone. updated_at is not touched.
                $linked += DB::table('letters')->whereIn('id', $rows->pluck('letter_id'))->whereNull('certificate_record_id')->update(['certificate_record_id' => $recordId]);
            }
        });

        return $linked;
    }

    /** Two students with the same ID in different majors share one record: they must not end up with two Foundations on it. */
    private function dropConflicts(array $link, array $unmatched): array
    {
        $oneTime = $this->rules->oneTimeTypes();
        // Live letters only: a Replaced letter and its replacement are one document, not two.
        $blocking = config('students.letters.live_statuses');
        $count = []; // "recordId|type" => letters that would count

        foreach (Letter::withoutGlobalScopes()->whereNotNull('certificate_record_id')->whereIn('letter_type', $oneTime)->whereIn('status', $blocking)->get(['certificate_record_id', 'letter_type']) as $l) {
            $key = $l->certificate_record_id.'|'.$l->letter_type;
            $count[$key] = ($count[$key] ?? 0) + 1;
        }
        foreach ($link as $row) {
            if (in_array($row['type'], $oneTime, true) && in_array($row['status'], $blocking, true)) {
                $key = $row['record_id'].'|'.$row['type'];
                $count[$key] = ($count[$key] ?? 0) + 1;
            }
        }

        $kept = [];
        foreach ($link as $row) {
            $key = $row['record_id'].'|'.$row['type'];
            // Cancelled and Replaced letters do not count, so they link whatever else is on the record.
            if (in_array($row['type'], $oneTime, true) && in_array($row['status'], $blocking, true) && ($count[$key] ?? 0) > 1) {
                $unmatched[] = [...$row, 'reason' => 'linking would give the record more than one live '.$row['type'].' letter'];
            } else {
                $kept[] = $row;
            }
        }

        return ['link' => $kept, 'unmatched' => $unmatched];
    }

    private function majorDiffers(?string $a, ?string $b): bool
    {
        $norm = fn (?string $s) => preg_replace('/[^\p{L}\p{N}]+/u', '', mb_strtolower((string) $s));

        return $norm($a) !== '' && $norm($b) !== '' && $norm($a) !== $norm($b);
    }
}
