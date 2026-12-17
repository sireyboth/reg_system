<?php

namespace App\Services\Students;

/** What an import did (or would do, for a dry run), row by row. */
class ImportReport
{
    /** Row-level details are capped so a broken 50 000-row file still returns a readable report. */
    private const MAX_DETAILS = 1000;

    public int $totalRows = 0;

    public int $created = 0;

    public int $updated = 0;

    public int $failed = 0;

    public int $warningRows = 0;

    /** Student's Problem import: students registered because they were not in the student list. */
    public int $studentsCreated = 0;

    /** The file's header row as written, so rejected rows can be handed back in the same layout. */
    public array $headers = [];

    /** @var list<array{row:int, student_code:?string, name:?string, messages:list<string>, values:list<?string>}> */
    public array $errors = [];

    /** @var list<array{row:int, student_code:?string, name:?string, messages:list<string>}> */
    public array $warnings = [];

    /** @var array<string, list<string>> e.g. ["Majors" => ["Law", ...]] */
    public array $createdSetup = [];

    /** Problem with the whole file (wrong layout, unreadable). */
    public ?string $fatal = null;

    public function __construct(public bool $dryRun, public string $mode) {}

    /** @param  list<?string>  $values  the row's cells as written in the file */
    public function addError(int $row, ?string $code, ?string $name, array $messages, array $values = []): void
    {
        $this->failed++;
        if (count($this->errors) < self::MAX_DETAILS) {
            $this->errors[] = [
                'row' => $row, 'student_code' => $code, 'name' => $name,
                'messages' => array_values(array_unique($messages)), 'values' => $values,
            ];
        }
    }

    public function addWarnings(int $row, ?string $code, ?string $name, array $messages): void
    {
        if ($messages === []) {
            return;
        }
        $this->warningRows++;
        if (count($this->warnings) < self::MAX_DETAILS) {
            $this->warnings[] = ['row' => $row, 'student_code' => $code, 'name' => $name, 'messages' => array_values($messages)];
        }
    }

    public function addCreatedSetup(string $list, string $name): void
    {
        $this->createdSetup[$list][] = $name;
    }

    public function toArray(): array
    {
        // Rows are saved in chunks, so a refused row can be reported after later rows: list them in file order.
        usort($this->errors, fn ($a, $b) => $a['row'] <=> $b['row']);
        usort($this->warnings, fn ($a, $b) => $a['row'] <=> $b['row']);

        return [
            'dry_run' => $this->dryRun,
            'mode' => $this->mode,
            'fatal' => $this->fatal,
            'total_rows' => $this->totalRows,
            'created' => $this->created,
            'updated' => $this->updated,
            'failed' => $this->failed,
            'warning_rows' => $this->warningRows,
            'students_created' => $this->studentsCreated,
            'details_limit' => self::MAX_DETAILS,
            'headers' => $this->headers,
            'errors' => $this->errors,
            'warnings' => $this->warnings,
            'created_setup' => $this->createdSetup,
        ];
    }
}
