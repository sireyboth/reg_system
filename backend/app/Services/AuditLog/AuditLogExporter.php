<?php

namespace App\Services\AuditLog;

use App\Models\ActivityLog;
use App\Models\CampusTransfer;
use App\Models\LookupOption;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Support\Collection;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

/**
 * One tab of the Audit Log as .xlsx, newest first. Each tab gets the columns that answer its question
 * (Old shift / New shift, or the major and batch of a new student); the others get one "Details" column.
 */
class AuditLogExporter
{
    private const SHEETS = [
        'enrollment' => 'Enrollment', 'shift' => 'Change shift', 'major' => 'Change major', 'batch' => 'Change batch',
        'campus' => 'Change campus', 'status' => 'Semester status', 'scholarship' => 'Scholarship', 'deleted' => 'Deleted students',
    ];

    /** The columns between the student and the person who made the change. */
    private const COLUMNS = [
        'enrollment' => ['Action', 'Major', 'Batch', 'Campus', 'Shift', 'Year', 'Semester'],
        'shift' => ['Old shift', 'New shift'],
        'major' => ['Old major', 'New major'],
        'batch' => ['Old batch', 'New batch'],
        'campus' => ['Record', 'Action', 'Old campus', 'New campus'],
        'status' => ['Year', 'Semester', 'Old status', 'New status'],
    ];

    private const EVENTS = [
        'created' => 'Added', 'updated' => 'Changed', 'deleted' => 'Deleted', 'restored' => 'Restored', 'login' => 'Signed in',
        'logout' => 'Signed out', 'login_failed' => 'Failed sign-in', 'imported' => 'Imported', 'exported' => 'Exported', 'pruned' => 'Log cleaned',
    ];

    /** Names the page uses that are not simply the record type in words. */
    private const RECORDS = ['StudentTermRecord' => 'Semester', 'StudentScholarship' => 'Scholarship', 'StudentPreviousEducation' => 'High school', 'Session' => 'Sign-in'];

    private const TABLES = [
        'major_id' => 'majors', 'shift_id' => 'shifts', 'campus_id' => 'campuses', 'batch_id' => 'batches', 'intake_id' => 'intakes',
        'class_group_id' => 'class_groups', 'degree_type_id' => 'degree_types', 'faculty_id' => 'faculties', 'academic_year_id' => 'academic_years',
    ];

    /** @var array<string, array<int|string, string>> column => id => name */
    private array $names = [];

    /** @var array<string, string> status code => name */
    private array $statuses = [];

    public function __construct(private AuditLines $lines) {}

    public function write(Builder $query, ?string $category, string $path): int
    {
        $this->loadNames();
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $sheet = ExcelSheet::first($writer, self::SHEETS[$category] ?? 'Audit log')->header([
            'No', 'Date and time', 'Student ID (អត្តលេខ)', 'Name (English)', 'Name (Khmer)',
            ...(self::COLUMNS[$category] ?? ['About', 'Record', 'Action', 'Details']),
            'Changed by', 'IP address',
        ]);

        $count = 0;
        $query->with('causer:id,name')->chunkByIdDesc(500, function (Collection $logs) use ($sheet, $category, &$count) {
            $subjects = $this->lines->subjects($logs);
            $transfers = $category === 'campus' ? $this->transfers($logs) : [];
            $terms = $category === 'status' ? $this->lines->terms($logs) : [];
            foreach ($logs as $log) {
                $subject = $this->lines->subjectFor($log, $subjects);
                $isStudent = $subject['type'] === 'student';
                $sheet->row([
                    ++$count,
                    $log->created_at?->timezone(config('attendance.timezone'))->format('Y-m-d H:i'),
                    $subject['code'],
                    $isStudent ? $subject['label'] : null,
                    $isStudent ? ($subjects[$log->subject_type][$log->subject_id] ?? null)?->name_kh : null,
                    ...$this->columns($log, $category, $subjects, $subject, $transfers, $terms),
                    $this->who($log),
                    $log->ip_address,
                ]);
            }
        });

        $sheet->finish();
        $writer->close();

        return $count;
    }

    private function columns(ActivityLog $log, ?string $category, array $subjects, array $subject, array $transfers, array $terms): array
    {
        $old = $log->properties['old'] ?? [];
        $new = $log->properties['new'] ?? [];
        $action = self::EVENTS[$log->event] ?? $log->event;

        switch ($category) {
            case 'enrollment':
                $placement = $this->lines->placement($log, $subjects) ?? [];

                return [$action, ...array_map(fn ($key) => $this->value($key, $placement[$key] ?? null), AuditLines::PLACEMENT)];
            case 'shift':
            case 'major':
            case 'batch':
                return [$this->value("{$category}_id", $old["{$category}_id"] ?? null), $this->value("{$category}_id", $new["{$category}_id"] ?? null)];
            case 'campus':
                $isTransfer = $log->record_type === 'CampusTransfer';
                // An edit's line holds only the fields that changed; the campuses are on the transfer itself.
                $all = $isTransfer ? [...($transfers[$log->record_id] ?? []), ...$old, ...$new] : [];

                return [
                    $isTransfer ? 'Campus transfer' : 'Student',
                    $action,
                    $this->value('campus_id', $isTransfer ? ($all['from_campus_id'] ?? null) : ($old['campus_id'] ?? null)),
                    $this->value('campus_id', $isTransfer ? ($all['to_campus_id'] ?? null) : ($new['campus_id'] ?? null)),
                ];
            case 'status':
                return [$terms[$log->id]['year_level'] ?? null, $terms[$log->id]['semester'] ?? null, $this->value('status', $old['status'] ?? null), $this->value('status', $new['status'] ?? null)];
            default:
                return [
                    $subject['type'] === 'student' ? null : $subject['label'],
                    self::RECORDS[$log->record_type] ?? Str::ucfirst(Str::lower(Str::headline($log->record_type))),
                    $action,
                    $this->details($log->event, $old, $new),
                ];
        }
    }

    /** The transfers behind one chunk of lines, in one query. */
    private function transfers(Collection $logs): array
    {
        $ids = $logs->where('record_type', 'CampusTransfer')->pluck('record_id')->unique()->values();

        return CampusTransfer::query()->findMany($ids)->keyBy('id')->map(fn ($record) => $record->getAttributes())->all();
    }

    /** "Phone: 012 → 015; Note: blank → ok", or the filled-in values of an added or deleted record. */
    private function details(string $event, array $old, array $new): string
    {
        $parts = [];
        foreach ($new ?: $old as $key => $value) {
            if ($event === 'updated') {
                $parts[] = $this->label($key).': '.($this->value($key, $old[$key] ?? null) ?? 'blank').' → '.($this->value($key, $value) ?? 'blank');
            } elseif ($key !== 'id' && ($text = $this->value($key, $value)) !== null) {
                $parts[] = $this->label($key).': '.$text;
            }
        }

        return Str::limit(implode('; ', $parts), 2000);
    }

    private function label(string $key): string
    {
        return Str::ucfirst(str_replace('_', ' ', preg_replace('/_id$/', '', $key)));
    }

    private function value(string $key, mixed $value): string|int|null
    {
        return match (true) {
            $value === null, $value === '', $value === [] => null,
            $value === ActivityLog::HIDDEN_VALUE => 'hidden',
            is_bool($value) => $value ? 'Yes' : 'No',
            is_array($value) => json_encode($value, JSON_UNESCAPED_UNICODE | JSON_UNESCAPED_SLASHES),
            $key === 'status' => $this->statuses[$value] ?? (string) $value,
            isset($this->names[$key]) => $this->names[$key][$value] ?? '#'.$value,
            is_int($value) => $value,
            default => (string) $value,
        };
    }

    /** The same words as the page for a line nobody signed in for. */
    private function who(ActivityLog $log): string
    {
        return $log->causer?->name ?? $log->causer_name
            ?? ($log->event === 'login_failed' ? 'Someone' : ($log->ip_address ? 'Public page' : 'System command'));
    }

    private function loadNames(): void
    {
        foreach (self::TABLES as $key => $table) {
            // Staff know a batch by its code (B24). Read from the table, so a name no longer in use still shows.
            $name = $table === 'batches' ? 'COALESCE(code, name_en)' : 'name_en';
            $this->names[$key] = DB::table($table)->selectRaw("id, {$name} AS label")->pluck('label', 'id')->all();
        }
        $options = LookupOption::query()->get(['id', 'type', 'code', 'name_en']);
        foreach (['absent_option_id', 'paid_option_id', 'account_approval_option_id'] as $key) {
            $this->names[$key] = $options->pluck('name_en', 'id')->all();
        }
        $this->statuses = $options->whereIn('type', ['term_status', 'student_status'])->pluck('name_en', 'code')->all();
    }
}
