<?php

namespace App\Services\IdCards;

use App\Models\ActivityLog;
use App\Models\Student;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;

/**
 * Keeps track of which ID cards were printed or exported (the PDF for the print house), so a card is not
 * made twice by accident. A card with either mark is locked on the ID cards screen until staff allow it
 * again; a new photo clears the marks too, because it makes a new card (StudentPhotos).
 *
 * The Excel file is only a list, not cards, so it sets no mark.
 */
class CardOutput
{
    /** What was done with the card => the column that keeps when. */
    public const COLUMNS = ['printed' => 'card_printed_at', 'exported' => 'card_exported_at'];

    /** Clears both marks; merged into the update that saves or removes a photo. */
    public const CLEARED = ['card_printed_at' => null, 'card_exported_at' => null];

    /** Marks these cards as printed or exported now. Returns how many. */
    public static function mark(string $action, array $ids): int
    {
        return self::change(Student::query()->whereIn('id', $ids), [self::COLUMNS[$action] => now()]);
    }

    /** Lets these cards be printed and exported again. Returns how many were locked. */
    public static function allowAgain(array $ids): int
    {
        return self::change(self::done(Student::query()->whereIn('id', $ids)), self::CLEARED);
    }

    /** Cards that were printed or exported. */
    public static function done(Builder $query): Builder
    {
        return $query->where(fn ($q) => $q->whereNotNull('card_printed_at')->orWhereNotNull('card_exported_at'));
    }

    /** Filter of the list: "none" (neither yet), "printed" or "exported". */
    public static function filter(Builder $query, string $output): Builder
    {
        return $output === 'none'
            ? $query->whereNull('card_printed_at')->whereNull('card_exported_at')
            : $query->whereNotNull(self::COLUMNS[$output]);
    }

    /** Saves the change and one log line per student, with a fixed number of queries for up to 500 cards. */
    private static function change(Builder $query, array $values): int
    {
        return DB::transaction(function () use ($query, $values) {
            $students = $query->lockForUpdate()->get(['id', 'card_printed_at', 'card_exported_at']);
            // toBase(): updated_at stays, as nothing in the student's own record changed.
            Student::query()->whereIn('id', $students->modelKeys())->toBase()->update($values);
            self::log($students, $values);

            return $students->count();
        });
    }

    private static function log(Collection $students, array $values): void
    {
        $shared = [
            'subject_type' => (new Student)->getMorphClass(), 'record_type' => 'StudentCardOutput', 'event' => 'updated',
            'causer_id' => auth()->id(), 'ip_address' => request()->ip(), 'created_at' => now(),
        ];
        $lines = $students->map(fn (Student $s) => [
            ...$shared,
            'subject_id' => $s->id,
            'record_id' => $s->id,
            'properties' => json_encode([
                'old' => array_map(fn ($c) => $s->{$c}?->toIso8601String(), array_combine(array_keys($values), array_keys($values))),
                'new' => array_map(fn ($v) => $v?->toIso8601String(), $values),
            ]),
        ]);
        foreach ($lines->chunk(100) as $chunk) {
            ActivityLog::query()->insert($chunk->values()->all());
        }
    }
}
