<?php

namespace App\Models;

/**
 * A province (or the capital) offered for a certificate's place of birth and current address.
 *
 * name_en / name_kh hold the BARE name. THE display rule lives here and nowhere else (the backend, the lookups and
 * the snapshot all call it):
 *   English: capital -> "Phnom Penh";  province -> "Kandal Province".
 *   Khmer:   capital -> "រាជធានី" + name;  province -> "ខេត្ត" + name (no space).
 */
class Province extends LookupModel
{
    public const CAPITAL = 'capital';

    public const PROVINCE = 'province';

    public const KINDS = [self::CAPITAL, self::PROVINCE];

    protected $table = 'provinces';

    protected $appends = ['display_en', 'display_kh'];

    /** Accessors: $province->display_en / display_kh (also in the JSON). */
    public function getDisplayEnAttribute(): string
    {
        return $this->kind === self::CAPITAL ? $this->name_en : $this->name_en.' Province';
    }

    public function getDisplayKhAttribute(): ?string
    {
        if ($this->name_kh === null || trim($this->name_kh) === '') {
            return null;
        }

        return ($this->kind === self::CAPITAL ? 'រាជធានី' : 'ខេត្ត').$this->name_kh;
    }
}
