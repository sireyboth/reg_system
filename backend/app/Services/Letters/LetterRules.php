<?php

namespace App\Services\Letters;

use App\Models\Letter;
use App\Models\LookupOption;

/**
 * The register's rules about WHICH letters may exist, in one place so the future Certificate module can reuse them.
 *
 * One-time documents (letter types marked is_one_time: Foundation, Pro. Certificate-AA / BA, Original Certificate): a
 * certificate record may have only one of each type. AA and BA are separate types, so they are counted separately.
 * A letter counts as "already issued" while it is In progress, Done, Reissue pending or Replaced (registrar's rule:
 * a Replaced document was issued, a reissue replaced it). Cancelled does not count. Another one is only possible
 * as a reissue (LetterIssuer with a reason, or an approved reissue request).
 * A Copy of a one-time document is allowed only once the original is Done.
 */
class LetterRules
{
    /** @var array<string, array{en: string, one_time: bool}>|null letter_type code => name and flag, read once per request */
    private ?array $types = null;

    public function isOneTime(?string $type): bool
    {
        return $type !== null && ($this->types()[$type]['one_time'] ?? false);
    }

    /** @return list<string> codes of the one-time letter types (inactive ones too: their letters still count) */
    public function oneTimeTypes(): array
    {
        return array_keys(array_filter($this->types(), fn ($t) => $t['one_time']));
    }

    /** Certificate letters print the student's details, so taking a number needs the required fields. */
    public function isCertificate(?string $type, ?string $copyOf = null): bool
    {
        $certificates = config('students.letters.certificate_types');
        if ($type === config('students.letters.copy_type')) {
            return in_array($copyOf, $certificates, true);
        }

        return in_array($type, $certificates, true);
    }

    /** @throws LetterRuleViolation */
    public function assertCanIssue(int $recordId, string $type, ?string $copyOf): void
    {
        if ($this->isOneTime($type)) {
            $existing = $this->issuedLetter($recordId, $type);
            if ($existing) {
                throw new LetterRuleViolation(
                    $this->alreadyIssuedMessage($existing).' A student can have only one. A lost or wrong document is reissued with approval.',
                    'one_time_exists', $existing, offerCopy: true,
                );
            }
        }

        if ($type === config('students.letters.copy_type') && $this->isOneTime($copyOf)) {
            $original = $this->query($recordId, $copyOf)->whereIn('status', ['done', 'in_progress', 'reissue_pending'])->orderBy('id')->first();
            if (! $original) {
                throw new LetterRuleViolation('This student has no '.$this->typeName($copyOf).' to copy.', 'copy_without_original');
            }
            if ($original->status !== 'done') {
                throw new LetterRuleViolation(
                    "A copy can only be made once the original ({$original->reference()}) is Done. It is now {$this->statusName($original->status)}.",
                    'original_not_done', $original,
                );
            }
        }
    }

    /**
     * The record's latest letter of a one-time type that counts as issued (see the class comment), or null.
     * Every campus: a record's one-time document counts wherever it was issued.
     */
    public function issuedLetter(int $recordId, string $type): ?Letter
    {
        return $this->query($recordId, $type)->whereIn('status', config('students.letters.blocking_statuses'))->orderByDesc('id')->first();
    }

    /** "Foundation already issued: Nº 0345/26 on 12 Mar 2026 (Done)." */
    public function alreadyIssuedMessage(Letter $existing): string
    {
        $on = ($existing->issue_date ?? $existing->created_at)->format('j M Y');

        return "{$this->typeName($existing->letter_type)} already issued: Nº {$existing->reference()} on {$on} ({$this->statusName($existing->status)}).";
    }

    public function typeName(?string $code): string
    {
        return $this->types()[$code]['en'] ?? (string) $code;
    }

    private function query(int $recordId, string $type)
    {
        return Letter::withoutGlobalScopes()->where('certificate_record_id', $recordId)->where('letter_type', $type);
    }

    private function statusName(string $status): string
    {
        return config("students.letters.statuses.{$status}.en") ?? $status;
    }

    private function types(): array
    {
        return $this->types ??= LookupOption::where('type', 'letter_type')->get(['code', 'name_en', 'is_one_time'])
            ->mapWithKeys(fn (LookupOption $o) => [$o->code => ['en' => $o->name_en, 'one_time' => (bool) $o->is_one_time]])->all();
    }
}
