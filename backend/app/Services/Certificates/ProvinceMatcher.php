<?php

namespace App\Services\Certificates;

use App\Models\CertificateRecord;
use App\Models\Province;
use Illuminate\Support\Collection;

/**
 * Finds the province an old typed place name means ("Siem Reap", "ខេត្តសៀមរាប", "Phnom Penh City"). Used once, by the
 * migration that moved certificate places to the Provinces list. Anything not matched exactly stays unmatched.
 */
class ProvinceMatcher
{
    /** @var Collection<string, Province> normalized name => province */
    private Collection $index;

    public function __construct()
    {
        $this->index = collect();
        foreach (Province::all() as $province) {
            foreach ([$province->name_en, $province->name_kh] as $name) {
                if ($name !== null && $this->normalize($name) !== '') {
                    $this->index->put($this->normalize($name), $province);
                }
            }
        }
    }

    /** The first text that names exactly one province (English column first, then Khmer). */
    public function match(?string ...$texts): ?Province
    {
        foreach ($texts as $text) {
            if ($text !== null && ($province = $this->index->get($this->normalize($text)))) {
                return $province;
            }
        }

        return null;
    }

    /** Sets the province of every record whose old typed text matches one. Records it cannot match are left unset. */
    public function linkRecords(): void
    {
        CertificateRecord::withTrashed()->whereNull('place_of_birth_province_id')->orWhereNull('current_address_province_id')
            ->chunkById(200, function ($records) {
                foreach ($records as $record) {
                    $birth = $record->place_of_birth_province_id ?? $this->match($record->place_of_birth_en, $record->place_of_birth_kh)?->id;
                    $address = $record->current_address_province_id ?? $this->match($record->current_address_en, $record->current_address_kh)?->id;
                    if ($birth || $address) {
                        // Straight to the table: a data move is not an edit (no activity log, no updated_at change).
                        CertificateRecord::withTrashed()->whereKey($record->id)->toBase()
                            ->update(['place_of_birth_province_id' => $birth, 'current_address_province_id' => $address]);
                    }
                }
            });
    }

    /** Lower case, no leading ខេត្ត / រាជធានី, no trailing Province / City, one spelling of Khmer "ta". */
    public function normalize(string $text): string
    {
        $text = str_replace(["\u{200B}", "\u{200C}", "\u{200D}"], '', trim($text));
        $text = mb_strtolower(preg_replace('/\s+/u', ' ', $text));
        $text = preg_replace('/^(ខេត្ត|រាជធានី)\s*/u', '', $text);
        $text = preg_replace('/\s+(province|city)$/u', '', $text);

        // Khmer writes the same sound with "្ត" or "្ដ" (កណ្តាល / កណ្ដាល); compare them as equal.
        return str_replace('្ដ', '្ត', trim($text));
    }
}
