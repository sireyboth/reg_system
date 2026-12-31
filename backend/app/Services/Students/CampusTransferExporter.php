<?php

namespace App\Services\Students;

use App\Models\CampusTransfer;
use App\Models\LookupOption;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Database\Eloquent\Builder;

/** The Campus Transfer list as .xlsx: one row per move, in the order on screen. */
class CampusTransferExporter
{
    private const HEADERS = [
        'No', 'State (ស្ថានភាព)', 'Student ID (អត្តលេខ)', 'Name (English)', 'Name (Khmer)', 'Sex', 'Major', 'Batch',
        'From campus (ពីសាខា)', 'Shift before', 'Year', 'Semester', 'Status before', 'Move out date (ថ្ងៃផ្ទេរចេញ)',
        'Reason (មូលហេតុ)', 'Recorded by', 'Recorded at', 'To campus (ទៅសាខា)', 'Campus first said', 'Registered on (ថ្ងៃចុះឈ្មោះ)',
        'New shift', 'New year', 'New semester', 'Status at new campus', 'Registered by',
    ];

    public function write(Builder $query, string $path): int
    {
        $statuses = LookupOption::query()->where('type', 'term_status')->pluck('name_en', 'code');
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $sheet = ExcelSheet::first($writer, 'Campus transfers')->header(self::HEADERS);

        $count = 0;
        // lazy() pages by offset, so the on-screen order is kept.
        foreach ($query->lazy(500) as $t) {
            /** @var CampusTransfer $t */
            $s = $t->student;
            $sheet->row([
                ++$count,
                $t->isWaiting() ? 'Waiting' : 'Completed',
                $s->student_code,
                $s->name_en,
                $s->name_kh,
                match ($s->gender) {
                    'M' => 'Male', 'F' => 'Female', default => $s->gender
                },
                $s->major?->name_en,
                $s->batch?->code ?: $s->batch?->name_en,
                $t->fromCampus?->name_en,
                $t->fromShift?->name_en,
                $t->year_level,
                $t->semester,
                $statuses[$t->from_status] ?? $t->from_status,
                $t->moved_on->format('Y-m-d'),
                $t->reason,
                $t->createdBy?->name,
                $t->created_at?->timezone(config('attendance.timezone'))->format('Y-m-d H:i'),
                $t->toCampus?->name_en,
                $t->plannedCampus?->name_en,
                $t->registered_on?->format('Y-m-d'),
                $t->toShift?->name_en,
                $t->registered_year_level,
                $t->registered_semester,
                $t->isWaiting() ? null : ($statuses[$t->to_status] ?? $t->to_status),
                $t->registeredBy?->name,
            ]);
        }

        $sheet->finish();
        $writer->close();

        return $count;
    }
}
