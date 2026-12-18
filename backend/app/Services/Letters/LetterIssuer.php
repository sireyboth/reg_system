<?php

namespace App\Services\Letters;

use App\Models\Letter;
use App\Models\CertificateRecord;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Takes a number and saves the letter, all in one transaction: the counter lock, the one-time check, the required
 * fields and the letter itself. If anything fails nothing is kept, so a failed
 * attempt never burns a number. The one-time check runs AFTER the counter is locked, so two clicks for the same
 * record queue up and the second one sees the first.
 */
class LetterIssuer
{
    public function __construct(
        private LetterNumbering $numbering,
        private LetterRules $rules,
        private LetterSnapshot $snapshot,
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated letter fields (type, copy_of_type, recipient, subject, urgent, language, campus_id, note, ...)
     *
     * @throws LetterRuleViolation
     * @throws ValidationException
     */
    public function issue(array $data, ?CertificateRecord $record, int $userId, ?Letter $replaces = null): Letter
    {
        return DB::transaction(function () use ($data, $record, $userId, $replaces) {
            $year = $this->numbering->currentYear();
            $number = $this->numbering->take($year);

            $person = [];
            $isCertificate = $this->rules->isCertificate($data['letter_type'], $data['copy_of_type'] ?? null);
            if ($record) {
                $this->rules->assertCanIssue($record->id, $data['letter_type'], $data['copy_of_type'] ?? null);

                $values = $this->snapshot->values($record);
                if ($isCertificate) {
                    $this->assertComplete($values);
                }
                $person = [...$this->snapshot->columns($values), 'certificate_record_id' => $record->id];
            } elseif ($isCertificate || $this->rules->isOneTime($data['letter_type'])) {
                throw ValidationException::withMessages(['certificate_record_id' => ['Choose the certificate record this letter is for.']]);
            }

            return Letter::create([
                ...$data, ...$person,
                'year' => $year, 'number' => $number, 'status' => 'in_progress',
                'issue_date' => $data['issue_date'] ?? now(config('students.letters.timezone'))->toDateString(),
                'replaces_letter_id' => $replaces?->id,
                'created_by' => $userId, 'updated_by' => $userId,
            ]);
        });
    }

    private function assertComplete(array $values): void
    {
        $missing = $this->snapshot->missing($values);
        if ($missing === []) {
            return;
        }

        $errors = [];
        foreach ($missing as $key => $label) {
            $errors["fields.{$key}"] = ["{$label} is required."];
        }
        throw ValidationException::withMessages(['fields' => ['Fill in: '.implode(', ', $missing).'.'], ...$errors]);
    }
}
