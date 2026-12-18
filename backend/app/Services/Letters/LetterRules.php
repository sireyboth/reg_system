<?php

namespace App\Services\Letters;

use App\Models\Letter;
use App\Models\LookupOption;

/**
 * The register's rules about WHICH letters may exist, in one place so the future Certificate module can reuse them.
 *
 * One-time documents (Foundation, Pro. Certificate-AA / BA, Original Certificate): a certificate record may have only one of each
 * type. AA and BA are separate types, so they are counted separately. Cancelled and Replaced letters do not count.
 * A Copy of a one-time document is allowed only once the original is Done.
 */
class LetterRules
{
    public function isOneTime(?string $type): bool
    {
        return in_array($type, config('students.letters.one_time_types'), true);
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
            $existing = $this->query($recordId, $type)->whereIn('status', config('students.letters.blocking_statuses'))->orderBy('id')->first();
            if ($existing) {
                $name = $this->typeName($type);
                $on = ($existing->issue_date ?? $existing->created_at)->toDateString();
                throw new LetterRuleViolation(
                    "This student already has a {$name}: {$existing->reference()} ({$this->statusName($existing->status)}), dated {$on}. "
                    .'A student can have only one. Create a Copy instead.',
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

    /** Every campus: a record's one-time document counts wherever it was issued. */
    private function query(int $recordId, string $type)
    {
        return Letter::withoutGlobalScopes()->where('certificate_record_id', $recordId)->where('letter_type', $type);
    }

    private function typeName(string $code): string
    {
        return LookupOption::where('type', 'letter_type')->where('code', $code)->value('name_en') ?? $code;
    }

    private function statusName(string $status): string
    {
        return config("students.letters.statuses.{$status}.en") ?? $status;
    }
}
