<?php

namespace App\Services\IdCards;

use App\Http\Resources\IdCardResource;
use App\Models\LookupOption;
use App\Models\Student;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Database\Eloquent\Builder;

/** The ID card list as .xlsx: what each card prints, whether it is valid, and whether the student has a photo yet. */
class IdCardExporter
{
    private const HEADERS = [
        'No', 'Student ID', 'Name (English)', 'Name (Khmer)', 'Sex', 'Program', 'Faculty', 'Major', 'Shift', 'Batch',
        'Campus', 'Card', 'Semester status', 'Photo', 'Photo uploaded at', 'Card printed at', 'Card exported at',
    ];

    public function write(Builder $query, string $path): int
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $sheet = ExcelSheet::first($writer, 'ID cards')->header(self::HEADERS);

        // Semester status names (Active, Dropout...), read once for the whole file.
        $statusNames = LookupOption::query()->where('type', 'term_status')->pluck('name_en', 'code');

        $count = 0;
        // lazy() pages by offset, so the order the table is sorted in is kept.
        foreach ($query->with(Student::ID_CARD_RELATIONS)->lazy(500) as $s) {
            $sheet->row([
                ++$count,
                $s->student_code,
                mb_strtoupper((string) $s->name_en), // as printed on the card
                $s->name_kh,
                $s->gender === 'F' ? 'Female' : ($s->gender === 'M' ? 'Male' : $s->gender),
                ['bachelor' => 'Bachelor', 'master' => 'Master', 'phd' => 'PhD'][CardProgram::of($s->degreeType?->code)],
                $s->major?->faculty?->name_en,
                $s->major?->name_en,
                $s->shift?->name_en,
                IdCardResource::batchNumber($s->batch?->code ?? $s->batch?->name_en), // number only, as on the card
                $s->campus?->name_en,
                CardValidity::isValid($s) ? 'Valid' : 'Not valid',
                ($status = CardValidity::currentStatus($s)) ? ($statusNames[$status] ?? $status) : null,
                $s->photo_path ? 'Uploaded' : 'Missing',
                $s->photo_uploaded_at?->format('Y-m-d H:i'),
                $s->card_printed_at?->format('Y-m-d H:i'),
                $s->card_exported_at?->format('Y-m-d H:i'),
            ]);
        }

        $sheet->finish();
        $writer->close();

        return $count;
    }
}
