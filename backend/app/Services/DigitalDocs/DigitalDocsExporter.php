<?php

namespace App\Services\DigitalDocs;

use App\Http\Resources\PortalRegistrationResource;
use App\Models\StudentContract;
use App\Models\StudentRequest;
use App\Services\Exports\ExcelFormat;
use App\Services\Exports\ExcelSheet;
use Illuminate\Database\Eloquent\Builder;

/** Digital Docs lists as .xlsx: the Drop Out / Long Leave requests and the student contracts. */
class DigitalDocsExporter
{
    private const REQUEST_HEADERS = [
        'No', 'Request no.', 'Type', 'Student ID', 'Name (English)', 'Name (Khmer)', 'Major', 'Batch', 'Shift', 'Campus',
        'Year / Semester', 'Phone (on the form)', 'Phone (student record)', 'Request date', 'Return date', 'Leave days',
        'Reason', 'Attachment', 'Status', 'Decided by', 'Decided on', 'Note to the student', 'Sent at',
    ];

    private const CONTRACT_HEADERS = [
        'No', 'Contract no.', 'Student ID', 'Name (English)', 'Name (Khmer)', 'Sex', 'Date of birth', 'Major', 'Batch',
        'Shift', 'Campus', 'Academic year', 'Year', 'Semester', 'Phone', 'Contract date',
        'Acknowledges (ទទួលស្គាល់ថា)', 'Promises and agrees (សន្យា និងយល់ព្រម)', 'Score record', 'Special case',
        'Why a second contract', 'Made by', 'Made at',
    ];

    private const STATUS_LABELS = [
        StudentRequest::STATUS_PENDING => 'Waiting for review',
        StudentRequest::STATUS_APPROVED => 'Approved',
        StudentRequest::STATUS_REJECTED => 'Rejected',
    ];

    public function writeRequests(Builder $query, string $path): int
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $sheet = ExcelSheet::first($writer, 'Requests')->header(self::REQUEST_HEADERS);

        $count = 0;
        // lazy() pages by offset, so the on-screen order is kept.
        $rows = $query->with(['student' => fn ($q) => $q->withTrashed()->with(PortalRegistrationResource::RELATIONS)])->lazy(500);
        foreach ($rows as $r) {
            $s = $r->student;
            $sheet->row([
                ++$count,
                $r->reference,
                $r->typeLabel(),
                $s?->student_code,
                $s?->name_en,
                $s?->name_kh,
                $s?->major?->name_en,
                $s?->batch?->code ?: $s?->batch?->name_en,
                $s?->shift?->name_en,
                $s?->campus?->name_en,
                $s?->current_year_level ? 'Y'.$s->current_year_level.($s->current_semester ? 'S'.$s->current_semester : '') : null,
                $r->phone,
                $s?->phone,
                $r->request_date?->toDateString(),
                $r->return_date?->toDateString(),
                $r->return_date ? (int) $r->request_date->diffInDays($r->return_date) : null,
                $r->reason,
                $r->attachment_name,
                self::STATUS_LABELS[$r->status] ?? $r->status,
                $r->decided_by_name,
                $r->decided_at?->format('Y-m-d H:i'),
                $r->decision_note,
                $r->created_at?->format('Y-m-d H:i'),
            ]);
        }

        $sheet->finish();
        $writer->close();

        return $count;
    }

    public function writeContracts(Builder $query, string $path): int
    {
        $writer = ExcelFormat::writer();
        $writer->openToFile($path);
        $sheet = ExcelSheet::first($writer, 'Contracts')->header(self::CONTRACT_HEADERS);

        $count = 0;
        foreach ($query->with(['academicYear:id,code,name_en', 'creator:id,name'])->lazy(500) as $c) {
            // As printed on the contract (copied when it was made), not today's student record.
            /** @var StudentContract $c */
            $s = $c->snapshot;
            $sheet->row([
                ++$count,
                $c->reference,
                $s['student_code'] ?? null,
                $s['name_en'] ?? null,
                $s['name_kh'] ?? null,
                match ($s['gender'] ?? null) { 'M' => 'Male', 'F' => 'Female', default => $s['gender'] ?? null },
                $s['date_of_birth'] ?? null,
                $s['major']['name_en'] ?? null,
                ($s['batch']['code'] ?? null) ?: ($s['batch']['name_en'] ?? null),
                $s['shift']['name_en'] ?? null,
                $s['campus']['name_en'] ?? null,
                $c->academicYear?->code ?: $c->academicYear?->name_en,
                $c->year_level,
                $c->semester,
                $c->phone,
                $c->contract_date?->toDateString(),
                $c->acknowledgement,
                $c->promise,
                $c->attachment_name,
                $c->is_special ? 'Yes' : 'No',
                $c->special_reason,
                $c->creator?->name,
                $c->created_at?->format('Y-m-d H:i'),
            ]);
        }

        $sheet->finish();
        $writer->close();

        return $count;
    }
}
