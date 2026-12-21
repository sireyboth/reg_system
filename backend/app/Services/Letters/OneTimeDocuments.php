<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\LookupOption;
use Illuminate\Database\Eloquent\Builder;

/**
 * What one-time documents a certificate record already has, for the Certificates list, the record page and the
 * Take number form. Read-only: the real guard is LetterRules::assertCanIssue inside the numbering transaction.
 *
 * "Issued" follows the registrar's rule (config students.letters.blocking_statuses): In progress, Done, Reissue
 * pending or Replaced. The chain lists every issued letter of the type, oldest first (old -> new after a reissue).
 */
class OneTimeDocuments
{
    /** @return list<array> one entry per one-time type, see forRecords() */
    public function issuedFor(CertificateRecord $record): array
    {
        return $this->forRecords([$record->id])[$record->id];
    }

    /**
     * One query for a whole page of records.
     *
     * @param  list<int>  $recordIds
     * @return array<int, list<array{type: string, name: string, short: string, issued: bool, letter: ?array, chain: list<array>}>>
     */
    public function forRecords(array $recordIds): array
    {
        $types = $this->types();
        $letters = $recordIds === [] || $types === [] ? collect() : Letter::withoutGlobalScopes()
            ->whereIn('certificate_record_id', $recordIds)
            ->whereIn('letter_type', array_keys($types))
            ->whereIn('status', config('students.letters.blocking_statuses'))
            ->orderBy('id')
            ->get(['id', 'year', 'number', 'letter_type', 'status', 'issue_date', 'created_at', 'certificate_record_id', 'replaces_letter_id'])
            ->groupBy(fn (Letter $l) => $l->certificate_record_id.'|'.$l->letter_type);

        $references = $letters->flatten()->mapWithKeys(fn (Letter $l) => [$l->id => $l->reference()]);

        $result = [];
        foreach ($recordIds as $id) {
            $result[$id] = [];
            foreach ($types as $code => $type) {
                $chain = $letters->get($id.'|'.$code, collect())->map(fn (Letter $l) => [
                    ...$this->brief($l),
                    // The letter it replaced may be outside this list (Cancelled ones are not issued), so look the number up only when known.
                    'replaces' => $l->replaces_letter_id ? ($references[$l->replaces_letter_id] ?? null) : null,
                ])->values()->all();

                $result[$id][] = [
                    'type' => $code,
                    'name' => $type['name'],
                    'short' => $type['short'],
                    'issued' => $chain !== [],
                    // The one that counts now: the newest (after a reissue, the replacement).
                    'letter' => $chain === [] ? null : $chain[array_key_last($chain)],
                    'chain' => $chain,
                ];
            }
        }

        return $result;
    }

    /** Certificate records that have an issued one-time document: of any one-time type, or of $type. */
    public function whereHasIssued(Builder $records, ?string $type): void
    {
        $codes = $type === null ? array_keys($this->types()) : [$type];
        $records->whereExists(fn ($q) => $q->selectRaw('1')->from('letters')
            ->whereColumn('letters.certificate_record_id', 'certificate_records.id')
            ->whereIn('letters.letter_type', $codes)
            ->whereIn('letters.status', config('students.letters.blocking_statuses')));
    }

    /** @return array<string, array{name: string, short: string}> one-time letter_type code => labels, in Academic Setup order */
    public function types(): array
    {
        $badges = config('students.letters.one_time_badges', []);

        return LookupOption::where('type', 'letter_type')->where('is_one_time', true)->ordered()->get(['code', 'name_en'])
            ->mapWithKeys(fn (LookupOption $o) => [$o->code => ['name' => $o->name_en, 'short' => $badges[$o->code] ?? $o->name_en]])->all();
    }

    private function brief(Letter $l): array
    {
        return [
            'id' => $l->id,
            'reference' => $l->reference(),
            'status' => $l->status,
            'issue_date' => ($l->issue_date ?? $l->created_at)?->toDateString(),
        ];
    }
}
