<?php

namespace App\Services\Letters;

use App\Models\Letter;
use App\Models\LetterCounter;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Letter numbers. Each year has one counter row; taking a number locks that row, adds 1 and returns it,
 * so two staff clicking at the same moment queue up and get different numbers (never max()+1, which
 * would let both read the same maximum). The count restarts at 1 each year.
 *
 * Call take() inside the transaction that saves the letter: the lock is then held until the letter exists,
 * so an abandoned form never burns a number. Numbers are never given back.
 */
class LetterNumbering
{
    /** The year letters are numbered in now (Cambodian time). */
    public function currentYear(): int
    {
        return (int) now(config('students.letters.timezone'))->year;
    }

    /** The next number for a year, locking its counter row until the surrounding transaction ends. */
    public function take(int $year): int
    {
        return DB::transaction(function () use ($year) {
            $counter = $this->lockedCounter($year);
            $counter->last_number++;
            $counter->save();

            return $counter->last_number;
        });
    }

    /** Last number taken in a year (0 when none), without locking. */
    public function last(int $year): int
    {
        return (int) LetterCounter::whereKey($year)->value('last_number');
    }

    /**
     * Sets the number the year starts from (the switch-over from the old sheet): the next letter gets $start.
     * It cannot go below a number that is already used.
     */
    public function setStart(int $year, int $start): void
    {
        DB::transaction(function () use ($year, $start) {
            $counter = $this->lockedCounter($year);
            $highest = $this->highestUsed($year);

            if ($start - 1 < $highest) {
                throw ValidationException::withMessages([
                    'start' => ['Letters up to '.Letter::format($highest, $year).' already exist, so the year cannot start below '.Letter::format($highest + 1, $year).'.'],
                ]);
            }

            $counter->last_number = $start - 1;
            $counter->save();
        });
    }

    /** Moves a year's counter up to at least $number (used after an import). Never moves it down. */
    public function raiseTo(int $year, int $number): void
    {
        DB::transaction(function () use ($year, $number) {
            $counter = $this->lockedCounter($year);
            if ($number > $counter->last_number) {
                $counter->last_number = $number;
                $counter->save();
            }
        });
    }

    private function highestUsed(int $year): int
    {
        return (int) Letter::withoutGlobalScopes()->where('year', $year)->max('number');
    }

    /** The year's counter row, created if missing, then locked (FOR UPDATE on databases that support it). */
    private function lockedCounter(int $year): LetterCounter
    {
        // insertOrIgnore, not firstOrCreate: two first-of-the-year clicks must not collide on the primary key.
        // A new counter starts at the highest number already used that year, so it can never go backwards.
        LetterCounter::query()->insertOrIgnore([
            'year' => $year, 'last_number' => $this->highestUsed($year), 'created_at' => now(), 'updated_at' => now(),
        ]);

        return LetterCounter::query()->whereKey($year)->lockForUpdate()->firstOrFail();
    }
}
