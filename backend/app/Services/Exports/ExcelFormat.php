<?php

namespace App\Services\Exports;

use OpenSpout\Common\Entity\Cell;
use OpenSpout\Common\Entity\Cell\StringCell;
use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Border;
use OpenSpout\Common\Entity\Style\BorderPart;
use OpenSpout\Common\Entity\Style\CellAlignment;
use OpenSpout\Common\Entity\Style\CellVerticalAlignment;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Options;
use OpenSpout\Writer\XLSX\Writer;

/**
 * The one look every Excel download shares. The registrar asked (2026-12-19) for Khmer OS Siemreap as the
 * only font in every export, so it is the writer's default font: a cell without its own style still gets it.
 * Change the font or the colours here, never in a single exporter.
 */
final class ExcelFormat
{
    public const FONT = 'Khmer OS Siemreap';

    public const FONT_SIZE = 10;

    /** Header row fill (light blue) and the fill of total rows (light grey). */
    public const HEADER_FILL = 'DDEBF7';

    public const TOTAL_FILL = 'F2F2F2';

    private const BORDER_COLOR = 'A6A6A6';

    /** Writer options with Khmer OS Siemreap as the default font of every cell. */
    public static function options(): Options
    {
        $options = new Options;
        $options->DEFAULT_ROW_STYLE = self::base();

        return $options;
    }

    public static function writer(?Options $options = null): Writer
    {
        return new Writer($options ?? self::options());
    }

    /**
     * Use these two instead of Cell::fromValue / Row::fromValues, which turn any text starting with "=" into
     * a live formula. Students type some of this text on public pages, so a formula in it would run on the
     * computer of the staff member who opens the export. Our own formulas are written as FormulaCell.
     */
    public static function valueCell(mixed $value, ?Style $style = null): Cell
    {
        return is_string($value) && str_starts_with($value, '=') ? new StringCell($value, $style) : Cell::fromValue($value, $style);
    }

    public static function valueRow(array $values, ?Style $style = null): Row
    {
        return new Row(array_map(fn ($value) => self::valueCell($value), $values), $style);
    }

    /** Plain text: the house font, vertically centred (Khmer text sits low otherwise). */
    public static function base(): Style
    {
        return (new Style)
            ->setFontName(self::FONT)
            ->setFontSize(self::FONT_SIZE)
            ->setCellVerticalAlignment(CellVerticalAlignment::CENTER);
    }

    /**
     * A data cell inside a table: thin grey border, one line. Without the explicit "no wrap", OpenSpout wraps
     * any text with a line break (long student notes) and those rows grow several times taller than the rest.
     */
    public static function cell(): Style
    {
        return self::base()->setBorder(self::border())->setShouldWrapText(false);
    }

    /** Column header: bold on light blue, centred, wrapped, bordered. */
    public static function header(): Style
    {
        return self::cell()
            ->setFontBold()
            ->setBackgroundColor(self::HEADER_FILL)
            ->setCellAlignment(CellAlignment::CENTER)
            ->setShouldWrapText(true);
    }

    /** Total row: bold on light grey, bordered. */
    public static function total(): Style
    {
        return self::cell()->setFontBold()->setBackgroundColor(self::TOTAL_FILL);
    }

    /** Sheet title, above the tables. */
    public static function title(): Style
    {
        return self::base()->setFontBold()->setFontSize(14);
    }

    /** Name of one table on a sheet with several tables. */
    public static function section(): Style
    {
        return self::base()->setFontBold()->setFontSize(11)->setFontColor('1F3864');
    }

    /** A short explanation line, in grey italics. */
    public static function note(): Style
    {
        return self::base()->setFontItalic()->setFontColor('595959');
    }

    public static function border(): Border
    {
        return new Border(...array_map(
            fn (string $side) => new BorderPart($side, self::BORDER_COLOR, Border::WIDTH_THIN),
            [Border::TOP, Border::RIGHT, Border::BOTTOM, Border::LEFT],
        ));
    }
}
