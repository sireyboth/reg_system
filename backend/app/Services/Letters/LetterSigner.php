<?php

namespace App\Services\Letters;

/** What is printed above a letter's signature, decided in one place for every printed document. */
class LetterSigner
{
    /**
     * The President signs under his own title. Anyone else signs on his behalf: the Khmer side gets "ជ.សាកលវិទ្យាធិការ"
     * and then their own title; the English side is just their own title (config students.letters.signer_positions).
     * No position (an old letter) is printed as the President.
     *
     * @return array{kh: list<string>, en: string}
     */
    public static function title(?string $position): array
    {
        $position = config("students.letters.signer_positions.{$position}") ?? config('students.letters.signer_positions.president');
        $own = ['kh' => $position['kh'], 'en' => strtoupper($position['en'])];

        return [
            'kh' => $position['on_behalf'] ? [config('students.letters.signer_on_behalf_prefix_kh'), $own['kh']] : [$own['kh']],
            'en' => $own['en'],
        ];
    }

    /**
     * A position fixes the person: the name(s) the position has in config replace whatever was sent, so a letter can
     * never say "President" over the Director's name. A name the position does not preset (the Vice President's English
     * name) is kept as typed. Without a position the data is returned unchanged.
     *
     * @param  array<string, mixed>  $data
     * @return array<string, mixed>
     */
    public static function withFixedNames(array $data): array
    {
        $position = config('students.letters.signer_positions.'.($data['signer_position'] ?? ''));
        if (! $position) {
            return $data;
        }

        return [
            ...$data,
            'signer_name' => $position['name_en'] ?? $data['signer_name'] ?? null,
            'signer_name_kh' => $position['name_kh'] ?? $data['signer_name_kh'] ?? null,
        ];
    }
}
