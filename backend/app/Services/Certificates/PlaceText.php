<?php

namespace App\Services\Certificates;

use App\Models\Province;

/**
 * The printed text of a place of birth / current address: a province's display text, or the typed "Other" text
 * exactly as typed (no prefix or suffix). Returns null (= missing) when nothing usable is chosen, and when Other has
 * only one of its two texts.
 */
class PlaceText
{
    /** @return array{en: string, kh: string|null}|null */
    public static function resolve(?Province $province, ?string $otherEn, ?string $otherKh): ?array
    {
        if ($province) {
            return ['en' => $province->display_en, 'kh' => $province->display_kh];
        }

        $en = trim((string) $otherEn);
        $kh = trim((string) $otherKh);

        return $en !== '' && $kh !== '' ? ['en' => $en, 'kh' => $kh] : null;
    }
}
