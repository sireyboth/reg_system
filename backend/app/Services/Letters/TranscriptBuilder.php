<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Services\Certificates\CertificateRecordData;
use App\Services\Certificates\CertificateScores;
use App\Services\Grading\GradingService;
use Illuminate\Validation\ValidationException;

/**
 * The content of the printed Official Transcript of a Transcript letter.
 *
 * The header (name, ID, degree...) always comes from the letter's snapshot. The course rows come from the letter's
 * certificate record the first time they are needed and are then frozen in letters.snap_transcript, so a later score
 * edit cannot change a transcript that was already issued.
 */
class TranscriptBuilder
{
    public function __construct(private CertificateRecordData $data, private CertificateScores $scores, private GradingService $grading) {}

    /** A Transcript letter that has a certificate record and is not cancelled. Anything else cannot be printed. */
    public function assertPrintable(Letter $letter): CertificateRecord
    {
        if ($letter->letter_type !== 'transcript' || $letter->status === 'cancelled') {
            throw ValidationException::withMessages(['letter' => ['Only a Transcript letter that is not cancelled can be printed.']]);
        }
        $record = $letter->certificateRecord;
        if (! $record) {
            throw ValidationException::withMessages(['letter' => ['This transcript letter is not linked to a certificate record.']]);
        }

        return $record;
    }

    /**
     * Course rows and totals as they stand in the record right now.
     *
     * Semesters 1..N, N = the Transcript limit of CertificateEligibility (min of paid_through and scored_through).
     * Only the latest attempt of each subject prints: a retake shows its new grade only.
     *
     * @return array{through: int, transfers: object, semesters: array<int, list<array>>, total_credits: float, gpa: ?float}
     */
    public function build(CertificateRecord $record): array
    {
        $evaluation = $this->data->evaluate($record);
        $through = (int) collect($evaluation['documents'])->firstWhere('key', 'transcript')['through'];

        // Transferred years print as one "Transfer from ..." block and add nothing to the totals.
        $transfers = array_filter($record->transfers(), fn ($y) => $y * 2 - 1 <= $through, ARRAY_FILTER_USE_KEY);
        $skip = $this->data->transferredSemesters(array_keys($transfers));

        $semesters = [];
        $scored = [];
        foreach ($this->data->present($record) as $no => $rows) {
            if ($no > $through || in_array($no, $skip, true)) {
                continue;
            }
            foreach ($rows as $r) {
                // score and grade_point feed the Percent Grade and Grade point columns; both stay null for TR, W, IP...
                $semesters[$no][] = [
                    'code' => $r['code'], 'title' => $r['title'], 'credits' => $r['credits'], 'grade' => $r['letter'],
                    'score' => $r['score'], 'grade_point' => $r['score'] === null ? null : $r['grade_point'],
                ];
                $scored[] = ['credits' => $r['credits'], 'score' => $r['score'], 'special_code' => $r['special_code']];
            }
        }
        // Totals over the printed rows only; IP, W, I... are not counted (CertificateScores::totals).
        $totals = $this->scores->totals($scored);

        return ['through' => $through, 'transfers' => (object) $transfers, 'semesters' => $semesters, 'total_credits' => $totals['credits_completed'], 'gpa' => $totals['gpa']];
    }

    /** The page's data: the saved rows when the transcript was printed before, otherwise the live ones (not saved). */
    public function view(Letter $letter): array
    {
        $record = $this->assertPrintable($letter);
        $frozen = $letter->snap_transcript !== null;
        $content = $letter->snap_transcript ?? $this->build($record);
        $p = $letter->person();

        return [
            'reference' => $letter->reference(),
            'status' => $letter->status,
            'frozen' => $frozen,
            // The Refresh action: only a letter that is not Done can be rebuilt from the record.
            'can_refresh' => $letter->status !== 'done',
            'issue_date' => $letter->issue_date?->toDateString(),
            'signer_position' => $letter->signer_position,
            'signer_position_name' => config("students.letters.signer_positions.{$letter->signer_position}.en"),
            'signer_title' => LetterSigner::title($letter->signer_position),
            'signer_name' => $letter->signer_name,
            'header' => [
                'given_name' => $p['en_given_name'], 'surname' => $p['en_surname'], 'date_of_birth' => $p['date_of_birth'],
                'place_of_birth' => $p['place_of_birth_en'], 'address' => $p['current_address_en'],
                'student_code' => $p['student_code'], 'sex' => $p['sex'], 'nationality' => $p['nationality'],
                'degree' => $p['degree'], 'major' => $p['major'], 'academic_year' => $p['academic_year'],
            ],
            'through' => $content['through'],
            // year => institution. Snapshots frozen before this field existed have none.
            'transfers' => (object) ($content['transfers'] ?? []),
            'semesters' => $content['semesters'],
            'total_credits' => $content['total_credits'],
            'gpa' => $content['gpa'],
        ];
    }

    /** First print: saves the rows (once) and the print date. Later calls change nothing. */
    public function freeze(Letter $letter, ?int $userId): void
    {
        $record = $this->assertPrintable($letter);
        $changes = [];
        if ($letter->snap_transcript === null) {
            $changes['snap_transcript'] = $this->build($record);
        }
        if ($letter->printed_at === null) {
            $changes['printed_at'] = now(config('students.letters.timezone'))->toDateString();
        }
        if ($changes) {
            $letter->update([...$changes, 'updated_by' => $userId]);
        }
    }

    /**
     * One-off for transcripts frozen before Percent Grade and Grade point were saved. Returns the rows changed.
     * Grade point comes from the letter (exact, same scale). The score is NOT in the old snapshot, so it is copied
     * from the record's current row only when that row still has the same letter; otherwise Percent Grade stays blank
     * rather than printing a number that may differ from what was issued.
     */
    public function backfillScores(Letter $letter, bool $save = true): int
    {
        $snap = $letter->snap_transcript;
        if ($snap === null || ! $letter->certificateRecord) {
            return 0;
        }
        $points = $this->grading->scale()->pluck('grade_point', 'letter');
        $live = $this->data->present($letter->certificateRecord);

        $changed = 0;
        foreach ($snap['semesters'] as $no => &$rows) {
            foreach ($rows as &$row) {
                if (array_key_exists('score', $row)) {
                    continue;
                }
                $match = collect($live[$no] ?? [])->first(fn ($r) => $r['code'] === $row['code'] && $r['title'] === $row['title'] && $r['letter'] === $row['grade']);
                $row['score'] = $match['score'] ?? null;
                $row['grade_point'] = $row['score'] === null ? null : ($points[$row['grade']] ?? null);
                // A letter row whose live score changed band keeps its point from the letter, only the percent is blank.
                if ($row['score'] === null && isset($points[$row['grade']])) {
                    $row['grade_point'] = $points[$row['grade']];
                }
                $changed++;
            }
            unset($row);
        }
        unset($rows);

        if ($changed && $save) {
            $letter->update(['snap_transcript' => $snap]);
        }

        return $changed;
    }

    /** Rebuilds the saved rows from the record. Only while the letter is not Done: a Done transcript was issued. */
    public function refresh(Letter $letter, ?int $userId): void
    {
        $record = $this->assertPrintable($letter);
        if ($letter->status === 'done') {
            throw ValidationException::withMessages(['status' => ['A Done transcript cannot be refreshed. Move it back to in progress first.']]);
        }
        $letter->update(['snap_transcript' => $this->build($record), 'updated_by' => $userId]);
    }
}
