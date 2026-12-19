<?php

namespace App\Services\Exams;

use App\Models\Exam\ExamRoom;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\Lecturer;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Writer\CSV\Writer as CsvWriter;

/**
 * Exam Setup lists as Excel (one sheet per list) or CSV (one list). The lecturer columns match
 * what LecturerImporter reads, so an exported sheet can be edited and imported back.
 */
class ExamSetupExporter
{
    /** list key => sheet name */
    public const LISTS = ['lecturers' => 'Lecturers', 'subjects' => 'Subjects', 'rooms' => 'Rooms'];

    public function writeXlsx(string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);

        $first = true;
        foreach (self::LISTS as $list => $title) {
            $sheet = $first ? ExcelSheet::first($writer, $title) : ExcelSheet::next($writer, $title);
            $first = false;

            [$headers, $rows] = $this->table($list);
            $sheet->header($headers);
            foreach ($rows as $row) {
                $sheet->row($row);
            }
            $sheet->finish();
        }

        $writer->close();
    }

    /** UTF-8 with BOM, so Excel shows Khmer names correctly. */
    public function writeCsv(string $path, string $list): void
    {
        $writer = new CsvWriter;
        $writer->openToFile($path);

        [$headers, $rows] = $this->table($list);
        $writer->addRow(Row::fromValues($headers));
        foreach ($rows as $row) {
            $writer->addRow(Row::fromValues($row));
        }

        $writer->close();
    }

    /** @return array{0: list<string>, 1: iterable<list<mixed>>} */
    private function table(string $list): array
    {
        $active = fn (bool $on) => $on ? 'Yes' : 'No';

        return match ($list) {
            'lecturers' => [
                ['ID', 'English Name', 'Khmer Name', 'Phone', 'Active'],
                Lecturer::query()->ordered()->get()
                    ->map(fn (Lecturer $l) => [$l->code, $l->name_en, $l->name_kh, $l->phone, $active($l->is_active)]),
            ],
            'subjects' => [
                ['Code', 'Subject', 'Khmer Name', 'Active'],
                ExamSubject::query()->ordered()->get()
                    ->map(fn (ExamSubject $s) => [$s->code, $s->name_en, $s->name_kh, $active($s->is_active)]),
            ],
            'rooms' => [
                ['Campus', 'Room', 'Building', 'Seat Limit', 'Active'],
                // A campus user only exports their own campuses' rooms.
                ExamRoom::query()->with('campus')
                    ->when(request()->user()?->campusIds(), fn ($q, $ids) => $q->whereIn('campus_id', $ids))
                    ->ordered()->get()
                    ->map(fn (ExamRoom $r) => [$r->campus?->name_en, $r->code, $r->building, $r->capacity, $active($r->is_active)]),
            ],
        };
    }
}
