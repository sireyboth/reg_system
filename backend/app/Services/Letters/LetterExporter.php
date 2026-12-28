<?php

namespace App\Services\Letters;

use App\Services\Exports\ExcelFormat;
use App\Models\Letter;
use App\Models\LookupOption;
use Carbon\CarbonInterface;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer as XlsxWriter;

/**
 * One month of the register as Excel, with the old Google Sheet's columns in the same order. Values are the letter's
 * snapshot (what was printed), never the student's current record.
 * LetterImporter reads the same columns, so an exported month can be loaded back.
 */
class LetterExporter
{
    /** The old sheet's columns, in its order. */
    public const SHEET_HEADERS = ['N0', 'Number', 'Name', 'Sex', 'ID', 'Batch', 'Major', 'ឯកទេស', 'Faculty', 'Letter', 'Phone', 'Issue Date', 'Print List', 'Action', 'Remark', 'Campus', 'Other'];

    /** Extra columns for the fields the old sheet did not have. */
    public const EXTRA_HEADERS = ['Khmer Name', 'Date of Birth', 'Place of Birth', 'Place of Birth (KH)', 'Address', 'Address (KH)', 'Academic Year', 'Degree'];

    public const HEADERS = [...self::SHEET_HEADERS, ...self::EXTRA_HEADERS];

    /** Every letter created in [$from, $to), oldest number first. */
    public function write(string $path, CarbonInterface $from, CarbonInterface $to): void
    {
        $writer = new XlsxWriter;
        $writer->openToFile($path);
        $writer->getCurrentSheet()->setName('Letters');
        $writer->addRow(ExcelFormat::valueRow(self::HEADERS, (new Style)->setFontBold()));

        $types = LookupOption::where('type', 'letter_type')->pluck('name_en', 'code');
        $n = 0;

        Letter::query()
            ->with('campus')
            ->where('created_at', '>=', $from)->where('created_at', '<', $to)
            ->orderBy('year')->orderBy('number')
            ->chunk(500, function ($letters) use ($writer, $types, &$n) {
                foreach ($letters as $letter) {
                    $writer->addRow(ExcelFormat::valueRow($this->row(++$n, $letter, $types)));
                }
            });

        $writer->close();
    }

    /** @param  \Illuminate\Support\Collection<string, string>  $types */
    public function row(int $n, Letter $letter, $types): array
    {
        $p = $letter->person();
        $status = config("students.letters.statuses.{$letter->status}");

        return [
            $n,
            $letter->reference(),
            $p['name'],
            $p['sex'],
            $p['student_code'],
            $p['batch'],
            $p['major'],
            $p['major_kh'],
            $p['faculty'],
            $types[$letter->letter_type] ?? $letter->letter_type,
            $p['phone'],
            $letter->issue_date?->toDateString(),
            $letter->printed_at?->toDateString(),
            $status['action'] ?? $letter->status,
            $status['remark'] ?? '',
            $letter->campus?->code ?? $letter->campus?->name_en,
            $this->other($letter, $types),
            $p['name_kh'],
            $p['date_of_birth'],
            $p['place_of_birth_en'],
            $p['place_of_birth_kh'],
            $p['current_address_en'],
            $p['current_address_kh'],
            $p['academic_year'],
            $p['degree'],
        ];
    }

    /** "Other": copy, urgent, language and note as one text, in the words the old sheet used. */
    private function other(Letter $letter, $types): string
    {
        $parts = [];
        if ($letter->letter_type === config('students.letters.copy_type')) {
            $of = $letter->copy_of_type ? ($types[$letter->copy_of_type] ?? $letter->copy_of_type) : null;
            $parts[] = $of ? "COPY ({$of})" : 'COPY';
        }
        if ($letter->urgent) {
            $parts[] = config('students.letters.urgent_word');
        }
        if ($letter->language) {
            $parts[] = strtoupper($letter->language);
        }
        if ($letter->note) {
            $parts[] = $letter->note;
        }

        return implode('; ', $parts);
    }
}
