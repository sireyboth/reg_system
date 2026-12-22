<?php

namespace App\Services\Certificates;

use App\Models\CertificateRecord;
use App\Models\CertificateSubjectResult;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Reads and writes a record's scores, and builds the input of CertificateEligibility from a saved record or an
 * unsaved form. Slot = one subject line of a semester; its LATEST attempt is the row nothing points at through
 * retake_of_id, and only that row counts and prints.
 */
class CertificateRecordData
{
    public function __construct(private CertificateScores $scores, private CertificateEligibility $eligibility) {}

    /** Eligibility and totals of a saved record. */
    public function evaluate(CertificateRecord $record): array
    {
        $rows = [];
        // Rows beyond the degree's last semester (a record switched from Bachelor to Associate) are ignored.
        $max = $this->scores->maxSemester($record->degree);
        $transferred = $this->transferredSemesters(array_keys($record->transfers()));
        foreach ($this->latest($record->results()->get())->where('semester_no', '<=', $max)->reject(fn ($r) => in_array($r->semester_no, $transferred, true)) as $r) {
            $rows[$r->semester_no][] = ['semester_no' => $r->semester_no, 'credits' => $r->credits, 'score' => $r->score, 'special_code' => $r->special_code];
        }

        return $this->eligibility->evaluate([
            'details' => $record->detailValues(),
            'paid_semesters' => $record->paid_semesters,
            'transferred_years' => array_keys($record->transfers()),
            'in_register_in' => $record->in_register_in,
            'in_register_out' => $record->in_register_out,
            'rows' => $rows,
        ]);
    }

    /**
     * Same, for an unsaved form. Returns the evaluation plus each row's calculated letter, in the order sent.
     *
     * @param  array<int, list<array>>  $semesters
     */
    public function evaluateDraft(array $details, ?array $paid, bool $in, bool $out, array $semesters, array $transferredYears = []): array
    {
        // The form sends province ids and Other texts; the check reads their printed text.
        $details = CertificateRecord::make($details)->detailValues();
        $rows = $letters = [];
        foreach ($semesters as $no => $list) {
            foreach ($list as $i => $row) {
                $result = $this->scores->resultOf($row['score'] ?? null, $row['special_code'] ?? null);
                $letters[$no][$i] = ['letter' => $result['letter'], 'grade_point' => $result['grade_point']];
                $rows[(int) $no][] = ['semester_no' => (int) $no, 'credits' => (float) ($row['credits'] ?? 0), 'score' => $result['score'], 'special_code' => $result['special_code']];
            }
        }

        return $this->eligibility->evaluate(['details' => $details, 'paid_semesters' => $paid, 'transferred_years' => $transferredYears, 'in_register_in' => $in, 'in_register_out' => $out, 'rows' => $rows]) + ['letters' => $letters];
    }

    /** @param  list<int>  $years @return list<int> */
    public function transferredSemesters(array $years): array
    {
        return collect($years)->flatMap(fn ($y) => [$y * 2 - 1, $y * 2])->all();
    }

    /**
     * The rows shown on the page: per semester, the latest attempts in print order, each with its older attempts.
     *
     * @return array<int, list<array>>
     */
    public function present(CertificateRecord $record): array
    {
        $all = $record->results()->get();
        $byId = $all->keyBy('id');
        $out = [];
        foreach ($this->latest($all) as $row) {
            $history = [];
            for ($old = $byId->get($row->retake_of_id); $old; $old = $byId->get($old->retake_of_id)) {
                array_unshift($history, ['id' => $old->id, 'credits' => $old->credits, 'score' => $old->score, 'special_code' => $old->special_code, 'letter' => $old->letter]);
            }
            $out[$row->semester_no][] = [
                'id' => $row->id, 'retake_of_id' => $row->retake_of_id, 'code' => $row->code, 'title' => $row->title,
                'credits' => $row->credits, 'score' => $row->score, 'special_code' => $row->special_code,
                'letter' => $row->letter, 'grade_point' => $row->grade_point, 'is_special' => $row->is_special,
                'history' => $history,
            ];
        }

        return $out;
    }

    /** Replaces the rows of the semesters given. Semesters not in $semesters are left alone. */
    public function save(CertificateRecord $record, array $semesters): void
    {
        DB::transaction(function () use ($record, $semesters) {
            $existing = $record->results()->get()->keyBy('id');

            foreach ($semesters as $no => $rows) {
                $no = (int) $no;
                $inSemester = $existing->where('semester_no', $no);
                $latestIds = $this->latest($inSemester)->pluck('id')->all();
                $parentIds = collect($rows)->pluck('retake_of_id')->filter()->map(fn ($v) => (int) $v)->all();

                // Sending an older attempt back as the row (instead of its retake) removes the retake: the old
                // attempt becomes the latest again.
                $sentIds = collect($rows)->pluck('id')->filter()->map(fn ($v) => (int) $v)->all();
                foreach ($sentIds as $id) {
                    if (in_array($id, $latestIds, true) || ! $inSemester->has($id)) {
                        continue;
                    }
                    $newer = $this->descendants($inSemester, $id);
                    if (array_intersect($newer, $sentIds)) {
                        throw ValidationException::withMessages(["semesters.{$no}" => ['A subject row is out of date. Reload the page and try again.']]);
                    }
                    foreach (collect($newer)->sortDesc() as $gone) {
                        CertificateSubjectResult::whereKey($gone)->delete();
                        $inSemester->forget($gone);
                        $existing->forget($gone);
                    }
                    $latestIds[] = $id;
                }
                $keep = [];

                foreach (array_values($rows) as $position => $row) {
                    $result = $this->scores->resultOf($row['score'] ?? null, $row['special_code'] ?? null);
                    $values = [
                        'semester_no' => $no, 'position' => $position, 'code' => $row['code'] ?? null, 'title' => $row['title'],
                        // Set by CourseResolver; code and title above stay as typed (the historical record).
                        'course_id' => $row['course_id'] ?? null,
                        'credits' => $row['credits'] ?? config('students.grading.default_credits'),
                        'is_special' => (bool) ($row['is_special'] ?? false), ...$result,
                    ];

                    if (! empty($row['id'])) {
                        $model = $inSemester->get((int) $row['id']);
                        if (! $model || ! in_array($model->id, $latestIds, true) || in_array($model->id, $parentIds, true)) {
                            throw ValidationException::withMessages(["semesters.{$no}" => ['A subject row is out of date. Reload the page and try again.']]);
                        }
                        if ($model->retake_of_id) {
                            // A retake keeps the original's code, title and kind: it is the same subject.
                            unset($values['code'], $values['title'], $values['is_special'], $values['course_id']);
                        }
                        $model->update($values);
                    } elseif (! empty($row['retake_of_id'])) {
                        $parent = $inSemester->get((int) $row['retake_of_id']);
                        if (! $parent || ! in_array($parent->id, $latestIds, true)) {
                            throw ValidationException::withMessages(["semesters.{$no}" => ['A retake must follow the latest attempt of a subject in the same semester.']]);
                        }
                        $model = CertificateSubjectResult::create([
                            ...$values, 'certificate_record_id' => $record->id, 'retake_of_id' => $parent->id,
                            'code' => $parent->code, 'title' => $parent->title, 'is_special' => $parent->is_special, 'course_id' => $parent->course_id,
                        ]);
                        $existing->put($model->id, $model);
                    } else {
                        $model = CertificateSubjectResult::create([...$values, 'certificate_record_id' => $record->id]);
                        $existing->put($model->id, $model);
                    }

                    // The whole chain stays in the original slot, so every older attempt shares the position.
                    $chain = [];
                    for ($old = $model->retake_of_id; $old; $old = $existing->get($old)?->retake_of_id) {
                        $chain[] = $old;
                    }
                    if ($chain) {
                        CertificateSubjectResult::whereIn('id', $chain)->update(['position' => $position]);
                    }
                    $keep = [...$keep, $model->id, ...$chain];
                }

                // Rows no longer sent (and their history) are removed, newest first because of the retake foreign key.
                $gone = $inSemester->keys()->diff($keep)->sortDesc();
                foreach ($gone as $id) {
                    CertificateSubjectResult::whereKey($id)->delete();
                }
            }
        });
    }

    /** Ids of every later attempt of the subject $id, following retake_of_id forward. */
    private function descendants(Collection $results, int $id): array
    {
        $found = [];
        for ($next = $results->firstWhere('retake_of_id', $id); $next; $next = $results->firstWhere('retake_of_id', $next->id)) {
            $found[] = $next->id;
        }

        return $found;
    }

    /** @param  Collection<int, CertificateSubjectResult>  $results  @return Collection<int, CertificateSubjectResult> */
    private function latest(Collection $results): Collection
    {
        $replaced = $results->pluck('retake_of_id')->filter()->flip();

        return $results->reject(fn ($r) => $replaced->has($r->id))->sortBy([['semester_no', 'asc'], ['position', 'asc'], ['id', 'asc']])->values();
    }
}
