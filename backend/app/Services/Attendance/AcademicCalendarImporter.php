<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AcademicEvent;
use App\Models\Batch;
use App\Services\Exams\LecturerImporter;
use App\Services\Students\CellValue;
use Carbon\CarbonImmutable;
use DateTimeInterface;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Throwable;

/**
 * Reads the registrar's calendar sheet: two columns, "Subject" and "Start Date" (month/day/year).
 * The subject says who and what: "B22 Y3S1 WK-MU Start" = batch B22, year 3, semester 1, weekend, make-up starts.
 * A row without a batch belongs to the batch and semester of the row above it.
 *
 * Dates that cannot be right are never changed silently: the office confirms each one (import() refuses until then).
 * Importing replaces the events of every batch + semester found in the file, and leaves the others alone.
 */
class AcademicCalendarImporter
{
    /** A semester shorter than this is a typing mistake (they run about 15 weeks). */
    private const SHORTEST_TERM_DAYS = 42;

    public function __construct(private LecturerImporter $files, private AcademicTerms $terms) {}

    /**
     * @param  array<int|string, string>  $fixes  row number => confirmed date (Y-m-d)
     * @param  list<int>  $examRows  rows the office confirmed to be the exam itself
     */
    public function import(string $path, string $extension, bool $dryRun, array $fixes, array $examRows, int $userId): array
    {
        $report = ['dry_run' => $dryRun, 'fatal' => null, 'events' => 0, 'terms' => 0, 'batches' => [], 'issues' => [], 'problems' => []];
        try {
            $rows = $this->files->readFirstSheet($path, $extension);
        } catch (Throwable) {
            return ['fatal' => 'The file could not be opened. Upload an .xlsx or .csv file.'] + $report;
        }

        $items = $this->items($rows, $report);
        if ($items === null) {
            return ['fatal' => 'No header row found. The file needs the columns "Subject" and "Start Date".'] + $report;
        }
        $report['issues'] = $this->issues($items);
        $report['events'] = $items->count();
        $report['batches'] = $items->pluck('batch_code')->unique()->values()->all();
        $groups = $items->unique(fn ($i) => "{$i['batch_id']}-{$i['year_level']}-{$i['semester']}");
        $report['terms'] = $groups->where('year_level', '>', 0)->count();
        if ($dryRun) {
            return $report;
        }

        $waiting = collect($report['issues'])->reject(fn ($issue) => isset($fixes[$issue['row']]));
        if ($waiting->isNotEmpty()) {
            return ['fatal' => "Confirm every date to check first ({$waiting->count()} left)."] + $report;
        }

        DB::transaction(function () use ($items, $groups, $fixes, $examRows, $userId) {
            $now = now();
            foreach ($groups as $group) {
                AcademicEvent::query()->where(['batch_id' => $group['batch_id'], 'year_level' => $group['year_level'], 'semester' => $group['semester']])->delete();
            }
            $insert = $items->map(function (array $item) use ($fixes, $examRows, $userId, $now) {
                if (in_array($item['row'], $examRows, true)) {
                    $item = [...$item, 'kind' => 'exam', 'phase' => ''];
                }

                return [
                    ...collect($item)->except(['row', 'batch_code', 'date'])->all(),
                    'date' => $fixes[$item['row']] ?? $item['date'],
                    'updated_by' => $userId, 'created_at' => $now, 'updated_at' => $now,
                ];
            });
            $insert->chunk(200)->each(fn (Collection $chunk) => AcademicEvent::query()->insert($chunk->values()->all()));
            foreach ($groups as $group) {
                $this->terms->sync($group['batch_id'], $group['year_level'], $group['semester'], $userId);
            }
        });

        return $report;
    }

    /** The events of the sheet, or null when it has no header row. */
    private function items(array $rows, array &$report): ?Collection
    {
        $header = null;
        foreach ($rows as $i => $row) {
            $names = array_map(fn ($v) => mb_strtolower((string) CellValue::text($v)), $row);
            $title = array_search('subject', $names, true);
            $date = array_search('start date', $names, true);
            if ($title !== false && $date !== false) {
                $header = $i;
                break;
            }
        }
        if ($header === null) {
            return null;
        }

        $batches = Batch::query()->get()->keyBy(fn (Batch $b) => mb_strtoupper((string) $b->code));
        $items = [];
        $who = null;
        foreach (array_slice($rows, $header + 1, null, true) as $i => $row) {
            $text = CellValue::text($row[$title] ?? null);
            $raw = $row[$date] ?? null;
            if ($text === null && CellValue::text($raw) === null) {
                continue;
            }
            $line = $i + 1;
            $problem = function (string $message) use (&$report, $line): void {
                $report['problems'][] = ['row' => $line, 'message' => $message];
            };
            $day = $this->date($raw);
            if ($text === null || $day === null) {
                $problem($text === null ? 'Subject is empty. Row skipped.' : "{$text}: the date is missing or not month/day/year. Row skipped.");

                continue;
            }
            $parsed = self::parse($text);
            if ($parsed['batch_code'] === null) {
                if (! $who) {
                    $problem("{$text}: no batch (B20, B21…). Row skipped.");

                    continue;
                }
                $parsed = [...$parsed, ...$who];
            }
            $who = ['batch_code' => $parsed['batch_code'], 'year_level' => $parsed['year_level'], 'semester' => $parsed['semester'], 'intake' => $parsed['intake']];
            $batch = $batches[$parsed['batch_code']] ?? null;
            if (! $batch) {
                $problem("{$text}: batch {$parsed['batch_code']} is not in Academic Setup. Row skipped.");

                continue;
            }
            $items[] = ['row' => $line, 'batch_id' => $batch->id, ...$parsed, 'title' => mb_substr($text, 0, 200), 'date' => $day];
        }

        return collect($items);
    }

    /** What a subject line means. The sheet is typed by hand, so the spelling mistakes are expected. */
    public static function parse(string $text): array
    {
        $rest = trim($text);
        $out = ['batch_code' => null, 'year_level' => 0, 'semester' => 0, 'intake' => 0];
        if (preg_match('/^B\s*(\d+)\b\s*(?:Y\s*(\d)\s*S\s*(\d))?\s*(?:\((\d)\))?/i', $rest, $m)) {
            $out = ['batch_code' => 'B'.$m[1], 'year_level' => (int) ($m[2] ?? 0), 'semester' => (int) ($m[3] ?? 0), 'intake' => (int) ($m[4] ?? 0)];
            $rest = substr($rest, strlen($m[0]));
        }
        $has = fn (string $pattern) => preg_match("/{$pattern}/i", $rest) === 1;

        $kind = match (true) {
            $has('scholarship|^\s*group') => 'scholarship',
            $has('e-?grade|grade\s+return|to\s+lec|exampaper|score\s+record|academi') => 'staff',
            $has('appeal|result\s+app') => 'appeal',
            $has('\bMU\b|\bMK\b|WU') => 'makeup',
            $has('an+ou.*adm') => 'admission_notice',
            $has('\badm') => 'admission',
            $has('result') => 'result',
            $has('exa?m') => 'exam',
            $has('\bW[DK]') => 'term',
            default => 'other',
        };
        $study = match (true) {
            $has('\bWD') => 'weekday',
            $has('\bWK') => 'weekend',
            default => '',
        };
        $phase = match (true) {
            in_array($kind, ['staff', 'scholarship'], true) && ! $has('admis') => '',
            $has('start') => 'start',
            $has('end\b') => 'end',
            default => '',
        };
        preg_match('/\bS([12])\b/i', $rest, $sitting);

        return [...$out, 'study' => $study, 'kind' => $kind, 'phase' => $phase, 'sitting' => (int) ($sitting[1] ?? 0)];
    }

    private function date(mixed $raw): ?string
    {
        if ($raw instanceof DateTimeInterface) {
            return $raw->format('Y-m-d');
        }
        $text = (string) CellValue::text($raw);
        if (preg_match('#^(\d{1,2})/(\d{1,2})/(\d{4})$#', $text, $m)) {
            [, $month, $day, $year] = $m;
        } elseif (preg_match('#^(\d{4})-(\d{1,2})-(\d{1,2})$#', $text, $m)) {
            [, $year, $month, $day] = $m;
        } else {
            return null;
        }

        return checkdate((int) $month, (int) $day, (int) $year) ? sprintf('%04d-%02d-%02d', $year, $month, $day) : null;
    }

    /** @return list<array{row: int, title: string, date: string, problem: string, suggestion: ?string, can_be_exam: bool}> */
    private function issues(Collection $items): array
    {
        $issues = [];
        $flag = function (array $item, string $problem, ?string $suggestion = null, bool $canBeExam = false) use (&$issues): void {
            $issues[$item['row']] ??= ['row' => $item['row'], 'title' => $item['title'], 'date' => $item['date'],
                'problem' => $problem, 'suggestion' => $suggestion === $item['date'] ? null : $suggestion, 'can_be_exam' => $canBeExam];
        };
        $day = fn (string $date) => CarbonImmutable::parse($date);
        $years = $items->map(fn ($i) => (int) substr($i['date'], 0, 4))->sort()->values();
        $usualYear = $years[intdiv($years->count(), 2)] ?? 0;

        // The same students and semester: all their dates are compared with each other.
        foreach ($items->groupBy(fn ($i) => "{$i['batch_id']}-{$i['year_level']}-{$i['semester']}-{$i['intake']}") as $semester) {
            $find = fn (string $kind, string $phase, string $study = '') => $semester->first(fn ($i) => $i['kind'] === $kind && $i['phase'] === $phase && $i['study'] === $study);

            foreach ($semester as $item) {
                if (abs((int) substr($item['date'], 0, 4) - $usualYear) > 3) {
                    $start = $find($item['kind'], 'start', $item['study']);
                    $year = $start && $start['row'] !== $item['row'] ? substr($start['date'], 0, 4) : (string) $usualYear;
                    $flag($item, 'The year looks wrong.', $year.substr($item['date'], 4));
                }
            }

            foreach (['weekday', 'weekend', ''] as $study) {
                foreach (['term', 'makeup'] as $kind) {
                    [$start, $end] = [$find($kind, 'start', $study), $find($kind, 'end', $study)];
                    if (! $start || ! $end) {
                        continue;
                    }
                    $short = $kind === 'term' && $day($start['date'])->diffInDays($day($end['date'])) < self::SHORTEST_TERM_DAYS;
                    if ($end['date'] > $start['date'] && ! $short) {
                        continue;
                    }
                    $next = $kind === 'term' ? $find('makeup', 'start', $study) : null;
                    $suggestion = null;
                    if ($next) { // the last class day before the make-up weeks
                        $last = $day($next['date'])->subDay();
                        while ($study === 'weekday' ? $last->isWeekend() : ($study === 'weekend' && ! $last->isWeekend())) {
                            $last = $last->subDay();
                        }
                        $suggestion = $last->format('Y-m-d');
                    }
                    $flag($end, $end['date'] <= $start['date'] ? 'Ends before it starts.' : 'Only a few weeks after the start.', $suggestion);
                }
            }

            $starts = $semester->filter(fn ($i) => $i['kind'] === 'term' && $i['phase'] === 'start')->pluck('date');
            foreach ($semester->where('kind', 'staff') as $item) {
                if ($starts->isNotEmpty() && preg_match('/reminder/i', $item['title']) && $item['date'] < $starts->min()) {
                    $submission = $semester->first(fn ($i) => preg_match('/grade\s+sub(mission)?\s*$/i', trim($i['title'])) === 1);
                    $flag($item, 'A reminder before the semester starts.', $submission ? $day($submission['date'])->subWeek()->format('Y-m-d') : null);
                }
            }

            foreach ([1, 2] as $sitting) {
                $papers = $semester->filter(fn ($i) => $i['kind'] === 'staff' && $i['sitting'] === $sitting && preg_match('/to\s+lec/i', $i['title']));
                $return = $semester->first(fn ($i) => $i['kind'] === 'staff' && $i['sitting'] === $sitting && preg_match('/grade\s+return/i', $i['title']));
                $exam = $semester->first(fn ($i) => $i['kind'] === 'exam' && $i['sitting'] === $sitting);
                if (! $exam && $papers->count() > 1) {
                    $flag($papers->sortBy('date')->first(), "Listed twice, and there is no S{$sitting} exam date. This one may be the exam.", null, true);
                }
                foreach ($papers as $paper) {
                    if ($return && $paper['date'] > $return['date']) {
                        $flag($paper, 'The papers reach the lecturer after the grades are due.', $exam ? $day($exam['date'])->addDay()->format('Y-m-d') : null);
                    }
                }
            }
        }
        ksort($issues);

        return array_values($issues);
    }
}
