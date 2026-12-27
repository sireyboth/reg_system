<?php

namespace App\Services\Students;

use Illuminate\Support\Facades\DB;

/**
 * Surname + given name worked out from the full name. The registrar's Excel sheet usually has only the full
 * name, while certificates need the two parts. The student form (student-form-view.tsx) uses the same rule.
 */
class NameParts
{
    /** Full name column => the two columns it fills. */
    public const COLUMNS = [
        'name_en' => ['en_surname', 'en_given_name'],
        'name_kh' => ['kh_surname', 'kh_given_name'],
    ];

    private const MAX_LENGTH = 100; // size of the surname / given name columns

    /**
     * Splits at the first space: Khmer and English names both put the family name first. A one-word name is not
     * split, so staff see the gap instead of a wrong guess.
     *
     * @return array{0: string, 1: string}|null
     */
    public static function split(?string $full): ?array
    {
        $parts = preg_split('/\s+/u', trim((string) $full), 2);

        return $parts && count($parts) === 2 ? [$parts[0], $parts[1]] : null;
    }

    /**
     * Names that still need their parts. "ready" has exactly two words; "review" has three or more, where the
     * surname itself may be two words; "unsplit" has one word (or is too long) and must be typed by hand.
     * A name with either part already filled is never listed, so nothing staff typed is replaced.
     *
     * @return array{ready: list<array>, review: list<array>, unsplit: list<array>}
     */
    public function pending(): array
    {
        $result = ['ready' => [], 'review' => [], 'unsplit' => []];

        // Query builder: no campus scope. Deleted students are left alone.
        $students = DB::table('students')->whereNull('deleted_at')->where('class_only', false)->orderBy('student_code')->orderBy('id')
            ->get(['id', 'student_code', 'name_en', 'name_kh', 'surname', 'given_name', 'en_surname', 'en_given_name', 'kh_surname', 'kh_given_name']);

        foreach ($students as $s) {
            foreach (self::COLUMNS as $full => [$surname, $given]) {
                // The older single-language columns still count as the English parts.
                $old = $full === 'name_en' && (filled($s->surname) || filled($s->given_name));
                if ($old || filled($s->{$surname}) || filled($s->{$given})) {
                    continue;
                }

                $parts = self::split($s->{$full});
                $fits = $parts && max(array_map('mb_strlen', $parts)) <= self::MAX_LENGTH;
                $group = ! $fits ? 'unsplit' : (self::split($parts[1]) ? 'review' : 'ready');
                $result[$group][] = [
                    'id' => $s->id, 'student_code' => $s->student_code, 'column' => $full, 'full' => $s->{$full},
                    'surname' => $fits ? $parts[0] : null, 'given' => $fits ? $parts[1] : null,
                ];
            }
        }

        return $result;
    }

    /**
     * Saves names from pending(). Not written to the change log: the parts only repeat the full name, and
     * thousands of entries would hide real edits (students:deploy-check reads that log).
     */
    public function save(array $names): void
    {
        DB::transaction(function () use ($names) {
            foreach (collect($names)->groupBy('column') as $full => $rows) {
                [$surname, $given] = self::COLUMNS[$full];
                // One UPDATE per 200 students instead of one per student.
                foreach ($rows->chunk(200) as $chunk) {
                    $case = 'case id '.str_repeat('when ? then ? ', $chunk->count()).'end';
                    $values = fn (string $key) => $chunk->flatMap(fn ($n) => [$n['id'], $n[$key]])->all();
                    $ids = $chunk->pluck('id')->all();
                    $marks = implode(',', array_fill(0, count($ids), '?'));

                    DB::update(
                        "update students set {$surname} = {$case}, {$given} = {$case} where id in ({$marks})",
                        [...$values('surname'), ...$values('given'), ...$ids],
                    );
                }
            }
        });
    }
}
