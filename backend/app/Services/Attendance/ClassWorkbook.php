<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AttendanceClass;
use OpenSpout\Writer\XLSX\Options;
use OpenSpout\Writer\XLSX\Writer;

/** One class's Excel file: the attendance sheet and the E-Grade as two sheets of the same workbook. */
class ClassWorkbook
{
    public function __construct(private AttendanceSheetExporter $attendance, private EGradeExporter $grades) {}

    public function write(AttendanceClass $class, string $path): void
    {
        $options = new Options;
        $writer = new Writer($options);
        $writer->openToFile($path);
        $finish = [$this->attendance->addSheet($writer, $options, $class)];
        $writer->addNewSheetAndMakeItCurrent();
        $finish[] = $this->grades->addSheet($writer, $options, $class);
        $writer->close();

        // Saved after each sheet: both add to the same parts of the file ([Content_Types].xml).
        foreach ($finish as $patch) {
            $zip = new \ZipArchive;
            if ($zip->open($path) !== true) {
                throw new \RuntimeException('Could not finish the Excel file.');
            }
            $patch($zip);
            if (! $zip->close()) {
                throw new \RuntimeException('Could not save the Excel file.');
            }
        }
    }
}
