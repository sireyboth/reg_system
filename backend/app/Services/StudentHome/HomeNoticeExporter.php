<?php

namespace App\Services\StudentHome;

use App\Models\HomeNotice;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Database\Eloquent\Builder;

/** The office notices as .xlsx, in the order on screen. */
class HomeNoticeExporter
{
    private const HEADERS = ['No', 'State', 'Title (ខ្មែរ)', 'Title (English)', 'Text (ខ្មែរ)', 'Text (English)', 'First day', 'Last day', 'Written by', 'Written at'];

    public function write(Builder $query, string $path): void
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $sheet = ExcelSheet::first($writer, 'Office notices')->header(self::HEADERS);

        $count = 0;
        foreach ($query->lazy(500) as $notice) {
            /** @var HomeNotice $notice */
            $sheet->row([
                ++$count,
                ucfirst($notice->state()),
                $notice->title_km,
                $notice->title_en,
                $notice->body_km,
                $notice->body_en,
                $notice->starts_on->format('Y-m-d'),
                $notice->ends_on->format('Y-m-d'),
                $notice->creator?->name,
                $notice->created_at?->timezone(config('attendance.timezone'))->format('Y-m-d H:i'),
            ]);
        }

        $sheet->finish();
        $writer->close();
    }
}
