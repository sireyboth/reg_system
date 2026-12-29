<?php

namespace App\Services\Attendance;

use App\Services\Exports\ExcelFormat;
use App\Models\Attendance\AcademicEvent;
use Illuminate\Support\Carbon;
use Illuminate\Support\Collection;
use OpenSpout\Common\Entity\Style\Style;
use OpenSpout\Writer\XLSX\Writer;

/**
 * The calendar as an Excel file for a hard copy or to edit and import again: the first two columns are the
 * ones the import reads, and every subject names its batch.
 */
class AcademicCalendarExporter
{
    /**
     * The holidays go on their own sheet: the import reads only the first one.
     *
     * @param  Collection<int, AcademicEvent>  $events  with their batch
     * @param  list<array{date: string, name_en: string, name_km: string}>  $holidays
     */
    public function write(Collection $events, array $holidays, string $path): void
    {
        $writer = new Writer;
        $writer->openToFile($path);
        $writer->addRow(ExcelFormat::valueRow(['Subject', 'Start Date', 'Batch', 'Year', 'Semester', 'Students', 'Intake', 'Day'], (new Style)->setFontBold()->setBackgroundColor('EDEDED')));
        foreach ($events as $event) {
            $writer->addRow(ExcelFormat::valueRow([
                $this->subject($event), $event->date->format('m/d/Y'), $event->batch->code, $event->year_level ?: '', $event->semester ?: '',
                $event->study, $event->intake ?: '', $event->date->format('l'),
            ]));
        }
        $writer->addNewSheetAndMakeItCurrent()->setName('Holidays');
        $writer->addRow(ExcelFormat::valueRow(['Date', 'Day', 'Holiday', 'ឈ្មោះបុណ្យ'], (new Style)->setFontBold()->setBackgroundColor('EDEDED')));
        foreach ($holidays as $holiday) {
            $date = Carbon::parse($holiday['date']);
            $writer->addRow(ExcelFormat::valueRow([$date->format('m/d/Y'), $date->format('l'), $holiday['name_en'], $holiday['name_km']]));
        }
        $writer->close();
    }

    /** A date added by hand may not say who it is for: put it in front, as the registrar's sheet does. */
    private function subject(AcademicEvent $event): string
    {
        if (preg_match('/^B\s*\d/i', $event->title)) {
            return $event->title;
        }
        $term = $event->year_level ? " Y{$event->year_level}S{$event->semester}" : '';
        $intake = $event->intake ? " ({$event->intake})" : '';
        $study = ['weekday' => ' WD', 'weekend' => ' WK'][$event->study] ?? '';

        return "{$event->batch->code}{$term}{$intake}{$study} {$event->title}";
    }
}
