<?php

namespace App\Services\Exports;

use OpenSpout\Common\Entity\Row;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\AutoFilter;
use OpenSpout\Writer\XLSX\Entity\SheetView;
use OpenSpout\Writer\XLSX\Writer;

/**
 * Writes one sheet of tables in the shared ExcelFormat look and sizes its columns to their content.
 *
 * Rows go straight to the file (large student exports stay low on memory). Widths are measured on the way
 * and given to the sheet at the end, which works because OpenSpout only writes the sheet's column widths,
 * frozen header and filter when the file is closed. Call finish() after the last row of each sheet.
 */
final class ExcelSheet
{
    /** Narrowest and widest column, in Excel's character units. Longer text is cut off on screen, not lost. */
    private const MIN_WIDTH = 6;

    private const MAX_WIDTH = 50;

    /** A header wider than this wraps onto two lines instead of widening its column. */
    private const MAX_HEADER_WIDTH = 18;

    /** @var array<int, float> column index (0-based) => width */
    private array $widths = [];

    /** Row number (1-based) of the main header, frozen at the top and given a filter. */
    private ?int $mainHeaderRow = null;

    private int $mainHeaderColumns = 0;

    private function __construct(private Writer $writer) {}

    /** The workbook's first sheet. The writer must already be open. */
    public static function first(Writer $writer, string $name): self
    {
        $writer->getCurrentSheet()->setName(self::safeName($name));

        return new self($writer);
    }

    /** A new sheet after the current one. */
    public static function next(Writer $writer, string $name): self
    {
        $writer->addNewSheetAndMakeItCurrent()->setName(self::safeName($name));

        return new self($writer);
    }

    public function title(string $text): self
    {
        return $this->write([$text], ExcelFormat::title(), measure: false);
    }

    public function section(string $text): self
    {
        return $this->write([$text], ExcelFormat::section(), measure: false);
    }

    public function note(string $text): self
    {
        return $this->write([$text], ExcelFormat::note(), measure: false);
    }

    public function blank(): self
    {
        return $this->write([], null, measure: false);
    }

    /**
     * Column header row. $main = the sheet's one table: it stays visible when scrolling and gets a filter
     * (leave it false on sheets with several tables, where a frozen header would hide the next table's).
     */
    public function header(array $cells, bool $main = true): self
    {
        if ($main) {
            $this->mainHeaderRow = $this->writer->getCurrentSheet()->getWrittenRowCount() + 1;
            $this->mainHeaderColumns = count($cells);
        }

        return $this->write($cells, ExcelFormat::header(), measure: true, header: true);
    }

    public function row(array $cells): self
    {
        return $this->write($cells, ExcelFormat::cell(), measure: true);
    }

    public function total(array $cells): self
    {
        return $this->write($cells, ExcelFormat::total(), measure: true);
    }

    /** Column widths, the frozen header and its filter. */
    public function finish(): void
    {
        $sheet = $this->writer->getCurrentSheet();
        foreach ($this->widths as $col => $width) {
            $sheet->setColumnWidth($width, $col + 1); // setColumnWidth counts columns from 1
        }

        if ($this->mainHeaderRow !== null && $this->mainHeaderColumns > 0) {
            $sheet->setSheetView((new SheetView)->setFreezeRow($this->mainHeaderRow + 1));
            $lastRow = max($this->mainHeaderRow, $sheet->getWrittenRowCount());
            $sheet->setAutoFilter(new AutoFilter(0, $this->mainHeaderRow, $this->mainHeaderColumns - 1, $lastRow));
        }
    }

    private function write(array $cells, ?Style $style, bool $measure, bool $header = false): self
    {
        $cells = array_values($cells);
        if ($measure) {
            foreach ($cells as $col => $value) {
                $width = self::widthOf($value);
                if ($header) {
                    $width = min($width, self::MAX_HEADER_WIDTH);
                }
                $this->widths[$col] = max($this->widths[$col] ?? self::MIN_WIDTH, min($width, self::MAX_WIDTH));
            }
        }
        $this->writer->addRow($style ? Row::fromValues($cells, $style) : Row::fromValues($cells));

        return $this;
    }

    /** Rough width of a value in Khmer OS Siemreap 10: Khmer letters are drawn wider than Latin ones. */
    private static function widthOf(mixed $value): float
    {
        if ($value === null || $value === '') {
            return 0;
        }
        if ($value instanceof \DateTimeInterface) {
            return 12;
        }

        $longest = 0;
        foreach (explode("\n", (string) $value) as $line) {
            // Khmer letters (U+1780-17B3) are wide; vowel signs and subscripts (U+17B4-17DD) sit on a letter.
            $letters = preg_match_all('/[\x{1780}-\x{17B3}]/u', $line);
            $signs = preg_match_all('/[\x{17B4}-\x{17DD}]/u', $line);
            $other = mb_strlen($line) - $letters - $signs;
            $longest = max($longest, $other * 1.1 + $letters * 1.6 + $signs * 0.3);
        }

        return $longest + 3; // padding and the filter arrow
    }

    /** Excel sheet names: at most 31 characters, none of \ / ? * [ ] : */
    private static function safeName(string $name): string
    {
        return mb_substr(trim(preg_replace('/[\\\\\/?*\[\]:]/', ' ', $name)), 0, 31) ?: 'Sheet';
    }
}
