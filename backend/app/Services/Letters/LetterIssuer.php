<?php

namespace App\Services\Letters;

use App\Models\Letter;
use App\Models\CertificateRecord;
use App\Models\LetterReissueRequest;
use App\Services\Certificates\CertificateRecordData;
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
        private CertificateRecordData $recordData,
    ) {}

    /**
     * @param  array<string, mixed>  $data  validated letter fields (type, copy_of_type, recipient, subject, urgent, language, campus_id, note, ...)
     * @param  Letter|null  $replaces  set by an approved reissue request: that letter is already Replaced, so no one-time check
     * @param  array{reason: string, note: ?string}|null  $reissue  a direct reissue from Take number. The CALLER checks the
     *                                                              letters.reissue_one_time permission; here it only says "if this
     *                                                              one-time document is already issued, replace it".
     *
     * @throws LetterRuleViolation
     * @throws ValidationException
     */
    public function issue(array $data, ?CertificateRecord $record, int $userId, ?Letter $replaces = null, ?array $reissue = null): Letter
    {
        return DB::transaction(function () use ($data, $record, $userId, $replaces, $reissue) {
            $year = $this->numbering->currentYear();
            $number = $this->numbering->take($year);

            $person = [];
            $isCertificate = $this->rules->isCertificate($data['letter_type'], $data['copy_of_type'] ?? null);
            if ($record) {
                if (! $replaces) {
                    $replaces = $this->checkOneTime($record, $data, $reissue, $userId);
                }

                $values = $this->snapshot->values($record);
                if ($isCertificate) {
                    $this->assertComplete($values);
                    // A reissue replaces a document that was already issued, so the student is not checked again.
                    if (! $replaces) {
                        $this->assertEligible($record, $data['letter_type'], $data['copy_of_type'] ?? null);
                    }
                }
                $person = [...$this->snapshot->columns($values), 'certificate_record_id' => $record->id];
            } elseif ($isCertificate || $this->rules->isOneTime($data['letter_type'])) {
                throw ValidationException::withMessages(['certificate_record_id' => ['Choose the certificate record this letter is for.']]);
            }

            $letter = Letter::create([
                ...$data, ...$person,
                'year' => $year, 'number' => $number, 'status' => 'in_progress',
                'issue_date' => $data['issue_date'] ?? now(config('students.letters.timezone'))->toDateString(),
                'replaces_letter_id' => $replaces?->id,
                'created_by' => $userId, 'updated_by' => $userId,
            ]);

            if ($reissue) {
                // Kept on record like an approved request: who reissued, when and why.
                LetterReissueRequest::create([
                    'letter_id' => $replaces->id, 'reason' => $reissue['reason'], 'note' => $reissue['note'] ?? null, 'status' => 'approved',
                    'requested_by' => $userId, 'requested_at' => now(), 'decided_by' => $userId, 'decided_at' => now(), 'new_letter_id' => $letter->id,
                ]);
            }

            return $letter;
        });
    }

    /**
     * Rule 2 (see LetterRules). Without a reissue a second one-time document is refused. With one, the issued letter is
     * marked Replaced and returned, so the new letter links to it.
     */
    private function checkOneTime(CertificateRecord $record, array $data, ?array $reissue, int $userId): ?Letter
    {
        try {
            $this->rules->assertCanIssue($record->id, $data['letter_type'], $data['copy_of_type'] ?? null);
        } catch (LetterRuleViolation $e) {
            if (! $reissue || $e->reason !== 'one_time_exists') {
                throw $e;
            }

            return $this->replace($e->existing, $userId);
        }

        if ($reissue) {
            throw ValidationException::withMessages(['reissue_reason' => ['There is no issued '.$this->rules->typeName($data['letter_type']).' to reissue: take a normal number.']]);
        }

        return null;
    }

    private function replace(Letter $existing, int $userId): Letter
    {
        $old = Letter::withoutGlobalScopes()->whereKey($existing->id)->lockForUpdate()->firstOrFail();

        // Only a document that was handed out is reissued. One still In progress was never printed: cancel it instead.
        $refusal = match ($old->status) {
            'in_progress' => "{$old->reference()} is still In progress. If it is wrong, cancel it and take a new number; no reissue is needed.",
            'reissue_pending' => "{$old->reference()} already has a reissue request waiting. Approve or reject that request instead.",
            default => null,
        };
        if ($refusal) {
            throw ValidationException::withMessages(['reissue_reason' => [$refusal]]);
        }

        // Done -> Replaced. A letter that is already Replaced (its replacement was cancelled) stays Replaced.
        if ($old->status === 'done') {
            $old->update(['status' => 'replaced', 'updated_by' => $userId]);
        }

        return $old;
    }

    /**
     * The Certificates rules (degree, payment from accounting, គល់បញ្ជី, scores) decide which documents a student may
     * get: the same answer the form shows as locked tabs, enforced here because the browser is never trusted.
     * A Copy follows the document it copies. Types the rules do not cover (added in Academic Setup) are not restricted.
     */
    private function assertEligible(CertificateRecord $record, string $type, ?string $copyOf): void
    {
        $key = $type === config('students.letters.copy_type') ? $copyOf : $type;
        $document = collect($this->recordData->evaluate($record)['documents'])->firstWhere('key', $key);
        if ($document && ! $document['allowed']) {
            throw ValidationException::withMessages(['letter_type' => [$document['name'].' is not available yet: '.implode('; ', $document['reasons']).'.']]);
        }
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
