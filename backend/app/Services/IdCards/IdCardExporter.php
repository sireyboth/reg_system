<?php

namespace App\Services\IdCards;

use App\Http\Resources\IdCardResource;
use App\Models\LookupOption;
use App\Models\Student;
use Illuminate\Database\Eloquent\Builder;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;

/** The ID card list as .xlsx: what each card prints, whether it is valid, and whether the student has a photo yet. */
class IdCardExporter
{
    private const HEADERS = [
        'No', 'Student ID', 'Name (English)', 'Name (Khmer)', 'Sex', 'Faculty', 'Major', 'Shift', 'Batch',
        'Campus', 'Card', 'Semester status', 'Photo', 'Photo uploaded at',
    ];

    public function write(Builder $query, string $path): int
    {
        $writer = new Writer;
        $writer->openToFile($path);
        $writer->addRow(Row::fromValues(self::HEADERS, (new Style)->setFontBold()));

        // Semester status names (Active, Dropout...), read once for the whole file.
        $statusNames = LookupOption::query()->where('type', 'term_status')->pluck('name_en', 'code');

        $count = 0;
        // lazy() pages by offset, so the order the table is sorted in is kept.
        foreach ($query->with(Student::ID_CARD_RELATIONS)->lazy(500) as $s) {
            $writer->addRow(Row::fromValues([
                ++$count,
                $s->student_code,
                mb_strtoupper((string) $s->name_en), // as printed on the card
                $s->name_kh,
                $s->gender === 'F' ? 'Female' : ($s->gender === 'M' ? 'Male' : $s->gender),
                $s->major?->faculty?->name_en,
                $s->major?->name_en,
                $s->shift?->name_en,
                IdCardResource::batchNumber($s->batch?->code ?? $s->batch?->name_en), // number only, as on the card
                $s->campus?->name_en,
                CardValidity::isValid($s) ? 'Valid' : 'Not valid',
                ($status = CardValidity::currentStatus($s)) ? ($statusNames[$status] ?? $status) : null,
                $s->photo_path ? 'Uploaded' : 'Missing',
                $s->photo_uploaded_at?->format('Y-m-d H:i'),
            ]));
        }

        $writer->close();

        return $count;
    }
}
