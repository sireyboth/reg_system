<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use Carbon\Carbon;
use OpenSpout\Common\Entity\Style\Border;
use OpenSpout\Common\Entity\Style\BorderPart;
use OpenSpout\Common\Entity\Style\CellAlignment;
use OpenSpout\Common\Entity\Style\CellVerticalAlignment;
use OpenSpout\Common\Entity\Style\Style;

/**
 * What the registrar's class sheets share (attendance sheet, E-Grade): colours, cell styles, the heading texts, the
 * university logo and the stored results of formulas. The writer library has no pictures and stores no formula
 * results, so those are added to the finished file.
 */
trait SheetParts
{
    // Colours of the registrar's sheet.
    private const NAVY = '1F3864';

    private const GREEN = '38A845';

    private const BLUE = '2F5597';

    private const RED = 'C00000';

    private const YELLOW_FILL = 'FFF2CC';

    private const RED_FILL = 'F4CCCC';

    private const GREY_FILL = 'EDEDED';

    private const LINE = 'BFBFBF';

    /** Dates of make-up and substitute days. */
    private const KIND_FILL = 'FCE4D6';

    /** The registrar's alert colours [fill, text], the same as on the screens and in the report card PDF. */
    private const ALERT_COLOURS = [
        'warning' => ['FDE047', '422006'],
        'second_warning' => ['FB923C', '431407'],
        'supplementary_exam' => ['DC2626', 'FFFFFF'],
        'retake_course' => ['7F1D1D', 'FFFFFF'],
    ];

    /** @var array<string, Style> */
    private array $styles = [];

    /**
     * "Faculty of Social Science", whether or not the stored name already starts with "Faculty of". A shared
     * subject (no class major) takes the faculty of the students' majors.
     */
    private function facultyText(AttendanceClass $class, $students): string
    {
        $name = $class->major?->faculty?->name_en
            ?? $students->map(fn ($s) => $s->major?->faculty?->name_en)->filter()->countBy()->sortDesc()->keys()->first();

        return $name ? 'Faculty of '.preg_replace('/^Faculty of\s+/i', '', $name) : 'Faculty of';
    }

    /** "TESOL+COMM": the class major, or every major on the list for a shared subject. */
    private function majorText(AttendanceClass $class, $students): string
    {
        if ($class->major) {
            return ($class->major->code ?: $class->major->name_en).($class->classGroup ? ' ('.($class->classGroup->code ?: $class->classGroup->name_en).')' : '');
        }

        return $students->map(fn ($s) => $s->major?->code ?: $s->major?->name_en)->filter()->unique()->sort()->implode('+');
    }

    /** Why an alert can be higher than the U and E on the sheet: absences at the campus the student moved from. */
    private function oldCampusText(int $absences): ?string
    {
        return $absences ? "Includes {$absences} ".($absences === 1 ? 'absence' : 'absences').' at the old campus' : null;
    }

    /** Style of a remark cell: the colour of the student's absence alert, or the given one when there is none. */
    private function alertStyle(?array $alert, array $otherwise = []): array
    {
        [$fill, $color] = self::ALERT_COLOURS[$alert['key'] ?? ''] ?? [null, null];

        return $fill ? ['fill' => $fill, 'color' => $color, 'bold' => true] : $otherwise;
    }

    /** "Make-up: 24-Dec-26 (public holiday), 31-Dec-26 · Substitute: ..."; null when every class was on its normal day. */
    private function changedDaysText(iterable $sessions): ?string
    {
        $days = collect($sessions)->filter(fn ($s) => $s->kindText())->groupBy(fn ($s) => $s->kindText());

        return $days->isEmpty() ? null : $days->map(fn ($list, $kind) => $kind.': '.$list->map(fn ($s) => Carbon::parse($s->date)->format('j-M-y').($s->kind_note ? " ({$s->kind_note})" : ''))->implode(', '))->implode('  ·  ');
    }

    /** "Batch 24" from a batch coded "B24" (or named "Batch 24"). */
    private function batchText(AttendanceClass $class): string
    {
        $value = (string) ($class->batch?->code ?: $class->batch?->name_en);

        return preg_match('/(\d+)/', $value, $m) ? 'Batch '.$m[1] : $value;
    }

    /**
     * Style from options: size, bold, italic, color, fill, align, valign, rotate, wrap, format and
     * b = [top, right, bottom, left] borders ('thin' / 'medium' / 'thick' black, 'grey' thin grey).
     */
    private function style(array $o): Style
    {
        $key = json_encode($o);
        if (isset($this->styles[$key])) {
            return $this->styles[$key];
        }
        $style = (new Style)->setFontName('Cambria')->setFontSize($o['size'] ?? 11)->setFontColor($o['color'] ?? '000000')
            ->setCellVerticalAlignment(match ($o['valign'] ?? 'center') {
                'top' => CellVerticalAlignment::TOP,
                'bottom' => CellVerticalAlignment::BOTTOM,
                default => CellVerticalAlignment::CENTER,
            });
        if (! empty($o['bold'])) {
            $style->setFontBold();
        }
        if (! empty($o['italic'])) {
            $style->setFontItalic();
        }
        if (isset($o['fill'])) {
            $style->setBackgroundColor($o['fill']);
        }
        if (isset($o['align'])) {
            $style->setCellAlignment(match ($o['align']) {
                'center' => CellAlignment::CENTER,
                'right' => CellAlignment::RIGHT,
                default => CellAlignment::LEFT,
            });
        }
        if (isset($o['rotate'])) {
            $style->setTextRotation($o['rotate']);
        }
        if (! empty($o['wrap'])) {
            $style->setShouldWrapText();
        }
        if (isset($o['format'])) {
            $style->setFormat($o['format']);
        }
        $parts = [];
        foreach (array_combine([Border::TOP, Border::RIGHT, Border::BOTTOM, Border::LEFT], $o['b'] ?? [null, null, null, null]) as $side => $kind) {
            if ($kind) {
                $parts[] = new BorderPart($side, $kind === 'grey' ? self::LINE : '000000', match ($kind) {
                    'thick' => Border::WIDTH_THICK,
                    'medium' => Border::WIDTH_MEDIUM,
                    default => Border::WIDTH_THIN,
                }, Border::STYLE_SOLID);
            }
        }
        if ($parts) {
            $style->setBorder(new Border(...$parts));
        }

        return $this->styles[$key] = $style;
    }

    /** 0-based column index to letters: 0 = A, 26 = AA. */
    private function letter(int $index): string
    {
        $letters = '';
        for ($n = $index + 1; $n > 0; $n = intdiv($n - 1, 26)) {
            $letters = chr(65 + ($n - 1) % 26).$letters;
        }

        return $letters;
    }

    /**
     * The computed values of the formulas, so previews that do not calculate still show them.
     *
     * @param  array<string, float|int|string>  $values  cell reference => value of its formula
     */
    private function withFormulaValues(string $xml, array $values): string
    {
        return preg_replace_callback('/<c r="([A-Z]+\d+)"([^>]*)><f>(.*?)<\/f><\/c>/', function ($m) use ($values) {
            if (! isset($values[$m[1]])) {
                return $m[0];
            }
            $value = $values[$m[1]];
            $type = is_string($value) && ! str_contains($m[2], ' t=') ? ' t="str"' : '';

            return '<c r="'.$m[1].'"'.$m[2].$type.'><f>'.$m[3].'</f><v>'.htmlspecialchars((string) $value, ENT_XML1).'</v></c>';
        }, $xml);
    }

    /** Recalculate when Excel opens the file, so the totals follow anything typed in. */
    private function recalculateOnOpen(\ZipArchive $zip): void
    {
        $workbook = (string) $zip->getFromName('xl/workbook.xml');
        if (! str_contains($workbook, '<calcPr')) {
            $zip->addFromString('xl/workbook.xml', str_replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>', $workbook));
        }
    }

    /**
     * @param  list<float>  $widths  widths of the columns under the logo box, rows 1-4
     * @param  int  $number  the sheet's number in the workbook, from 1
     */
    private function withLogo(\ZipArchive $zip, string $xml, array $widths, int $number): string
    {
        // Logo in the top-left box, centred. Column width in pixels ≈ characters × 7 + 5;
        // 1 px = 9525 EMU. The logo is 240 x 337 px, drawn 118 px tall.
        $logo = resource_path('exports/logo_wu.png');
        if (is_file($logo)) {
            $heightPx = 118;
            $widthPx = (int) round($heightPx * 240 / 337);
            $colPx = array_map(fn ($w) => (int) ($w * 7 + 5), $widths);
            $left = max(0, intdiv(array_sum($colPx) - $widthPx, 2));
            $col = 0;
            while ($col < count($colPx) - 1 && $left >= $colPx[$col]) {
                $left -= $colPx[$col++];
            }
            $zip->addFile($logo, 'xl/media/logo_wu.png');
            $zip->addFromString("xl/drawings/drawing{$number}.xml",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">'
                .'<xdr:oneCellAnchor><xdr:from><xdr:col>'.$col.'</xdr:col><xdr:colOff>'.($left * 9525).'</xdr:colOff><xdr:row>0</xdr:row><xdr:rowOff>95250</xdr:rowOff></xdr:from>'
                .'<xdr:ext cx="'.($widthPx * 9525).'" cy="'.($heightPx * 9525).'"/><xdr:pic><xdr:nvPicPr><xdr:cNvPr id="2" name="Logo"/><xdr:cNvPicPr><a:picLocks noChangeAspect="1"/></xdr:cNvPicPr></xdr:nvPicPr>'
                .'<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="rId1"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>'
                .'<xdr:spPr><a:xfrm><a:off x="0" y="0"/><a:ext cx="'.($widthPx * 9525).'" cy="'.($heightPx * 9525).'"/></a:xfrm><a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic><xdr:clientData/></xdr:oneCellAnchor></xdr:wsDr>');
            $zip->addFromString("xl/drawings/_rels/drawing{$number}.xml.rels",
                '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/logo_wu.png"/></Relationships>');

            $relName = "xl/worksheets/_rels/sheet{$number}.xml.rels";
            $drawingRel = '<Relationship Id="rIdLogo" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing'.$number.'.xml"/>';
            $rels = $zip->getFromName($relName);
            $zip->addFromString($relName, $rels
                ? str_replace('</Relationships>', $drawingRel.'</Relationships>', $rels)
                : '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">'.$drawingRel.'</Relationships>');
            if (! str_contains($xml, 'xmlns:r=')) {
                $xml = preg_replace('/<worksheet\b/', '<worksheet xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"', $xml, 1);
            }
            $xml = preg_match('/<legacyDrawing\b/', $xml)
                ? preg_replace('/<legacyDrawing\b/', '<drawing r:id="rIdLogo"/><legacyDrawing', $xml, 1)
                : str_replace('</worksheet>', '<drawing r:id="rIdLogo"/></worksheet>', $xml);

            $types = (string) $zip->getFromName('[Content_Types].xml');
            $png = str_contains($types, 'Extension="png"') ? '' : '<Default Extension="png" ContentType="image/png"/>';
            $zip->addFromString('[Content_Types].xml', str_replace('</Types>', $png.'<Override PartName="/xl/drawings/drawing'.$number.'.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>', $types));
        }

        return $xml;
    }
}
