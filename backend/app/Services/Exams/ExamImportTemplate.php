<?php

namespace App\Services\Exams;

use App\Models\Batch;
use App\Models\Exam\ExamSubject;
use App\Models\Exam\Lecturer;
use App\Models\Major;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;

/**
 * The exam student file template (.xlsx) for ExamCandidateImporter: the "Students" sheet has the importer's
 * columns, and Major, Subject, Lecturer and Batch are drop-downs of the names the system already knows, so a
 * typed name always matches its record (no "names to confirm", no misspelled majors on the roster).
 *
 * The lists sit on a hidden "Lists" sheet. The importer only reads the first sheet, so they never get imported.
 * The writer library cannot do drop-downs, so patch() adds them to the finished file, like AttendanceSheetExporter.
 */
class ExamImportTemplate
{
    /** Same order as the header the importer looks for (ExamCandidateImporter::HEADERS). */
    private const HEADER = ['N.O', 'Full Name', 'Student ID', 'Phone Number', 'Major', 'Subject', 'Lecturer', 'Batch'];

    /** Rows that get the drop-downs. An exam file is a few hundred rows; this leaves plenty of room. */
    private const LAST_ROW = 3000;

    public function write(string $path): void
    {
        // Batch by code like the student export ("B24"): that is how exam files and candidates write it.
        $lists = [
            'Major' => ['column' => 'E', 'names' => Major::active()->ordered()->pluck('name_en')],
            'Subject' => ['column' => 'F', 'names' => ExamSubject::active()->ordered()->pluck('name_en')],
            'Lecturer' => ['column' => 'G', 'names' => Lecturer::active()->ordered()->pluck('name_en')],
            'Batch' => ['column' => 'H', 'names' => Batch::active()->orderByDesc('name_en')->get(['code', 'name_en'])
                ->map(fn (Batch $b) => $b->code ?: $b->name_en)],
        ];
        foreach ($lists as &$list) {
            $list['names'] = $list['names']->filter()->unique()->values()->all();
        }
        unset($list);

        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        ExcelSheet::first($writer, 'Students')->header(self::HEADER)->finish();

        // One column per list on the second sheet: A = Major, B = Subject, C = Lecturer, D = Batch.
        $sheet = ExcelSheet::next($writer, 'Lists');
        $sheet->header(array_keys($lists), main: false);
        $longest = max(array_map(fn ($l) => count($l['names']), $lists));
        for ($i = 0; $i < $longest; $i++) {
            $sheet->row(array_map(fn ($l) => $l['names'][$i] ?? null, array_values($lists)));
        }
        $sheet->finish();
        $writer->close();

        $this->patch($path, $lists);
    }

    /**
     * Adds a strict drop-down on each list column of the Students sheet and hides the Lists sheet.
     * A list with no names gets no drop-down (it would block every value).
     *
     * @param  array<string, array{column: string, names: list<string>}>  $lists
     */
    private function patch(string $path, array $lists): void
    {
        $zip = new \ZipArchive;
        if ($zip->open($path) !== true) {
            throw new \RuntimeException('Could not finish the import template.');
        }

        $rules = '';
        $count = 0;
        $listColumn = 'A';
        foreach ($lists as $label => $list) {
            $names = count($list['names']);
            if ($names > 0) {
                $range = "Lists!\${$listColumn}\$2:\${$listColumn}\$".($names + 1);
                $setup = $label === 'Subject' || $label === 'Lecturer' ? 'Exam Setup' : 'Academic Setup';
                $rules .= '<dataValidation type="list" allowBlank="1" showInputMessage="1" showErrorMessage="1"'
                    .' errorTitle="'.$label.'" error="Choose a '.strtolower($label).' from the list. A new one must be added in '.$setup.' first, then download the template again."'
                    .' promptTitle="'.$label.'" prompt="Choose from the list."'
                    .' sqref="'.$list['column'].'2:'.$list['column'].self::LAST_ROW.'"><formula1>'.$range.'</formula1></dataValidation>';
                $count++;
            }
            $listColumn++;
        }

        if ($count > 0) {
            // Excel rejects a sheet whose parts are out of order ("We found a problem with some content"):
            // <dataValidations> must come before any of these. OpenSpout writes some of them (legacyDrawing).
            $sheetPath = 'xl/worksheets/sheet1.xml';
            $xml = (string) $zip->getFromName($sheetPath);
            $block = '<dataValidations count="'.$count.'">'.$rules.'</dataValidations>';
            $after = '/<(hyperlinks|printOptions|pageMargins|pageSetup|headerFooter|rowBreaks|colBreaks|drawing|legacyDrawing|tableParts|extLst)\b/';
            // substr_replace, not preg_replace: the ranges ("$A$2") would be read as regex back-references.
            $xml = preg_match($after, $xml, $m, PREG_OFFSET_CAPTURE)
                ? substr_replace($xml, $block, $m[0][1], 0)
                : str_replace('</worksheet>', $block.'</worksheet>', $xml);
            $zip->addFromString($sheetPath, $xml);
        }

        $workbook = (string) $zip->getFromName('xl/workbook.xml');
        // OpenSpout already writes state="visible" on every sheet: change it rather than add a second one.
        $workbook = preg_replace_callback('/<sheet name="Lists"[^>]*>/', function ($m) {
            $tag = preg_replace('/\sstate="[^"]*"/', '', $m[0]);

            return str_replace('<sheet ', '<sheet state="hidden" ', $tag);
        }, $workbook, 1);
        $zip->addFromString('xl/workbook.xml', $workbook);

        $zip->close();
    }
}
