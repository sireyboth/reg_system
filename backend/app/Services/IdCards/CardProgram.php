<?php

namespace App\Services\IdCards;

use App\Models\DegreeType;
use Illuminate\Database\Eloquent\Builder;

/**
 * The program of an ID card: Master, PhD, or Bachelor for every other degree (Associate too) and for
 * students without one. It decides the card's colour and the program tabs of the ID cards screen.
 * Which degree codes are Master and PhD is set in config students.id_card_designs.
 */
class CardProgram
{
    public const ALL = ['bachelor', 'master', 'phd'];

    /** The program for a degree type code, ignoring case and spaces. */
    public static function of(?string $degreeCode): string
    {
        $programs = array_change_key_case(config('students.id_card_designs'), CASE_UPPER);

        return $programs[mb_strtoupper(trim((string) $degreeCode))] ?? 'bachelor';
    }

    public static function filter(Builder $query, string $program): Builder
    {
        $ids = fn (callable $match) => DegreeType::query()->get(['id', 'code'])->filter(fn ($d) => $match(self::of($d->code)))->modelKeys();

        return $program === 'bachelor'
            // Everyone who is not Master or PhD, so students without a degree type are never left out.
            ? $query->where(fn ($q) => $q->whereNull('degree_type_id')->orWhereNotIn('degree_type_id', $ids(fn ($p) => $p !== 'bachelor')))
            : $query->whereIn('degree_type_id', $ids(fn ($p) => $p === $program));
    }
}
