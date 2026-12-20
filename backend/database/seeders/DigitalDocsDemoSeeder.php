<?php

namespace Database\Seeders;

use App\Models\AcademicYear;
use Illuminate\Database\Eloquent\Model;
use App\Models\Student;
use App\Models\StudentContract;
use App\Models\StudentPortalAccount;
use App\Models\StudentRequest;
use App\Models\User;
use App\Services\DigitalDocs\StudentContracts;
use App\Services\DigitalDocs\StudentRequests;
use Illuminate\Database\Seeder;
use Illuminate\Support\Carbon;
use Illuminate\Support\Str;

/**
 * Sample Digital Docs data (Drop Out, Long Leave, Contracts) for trying the pages. Local development
 * only: it refuses to run in production. Uses students already in the database (ones with a Khmer
 * name and a birth date) and small made-up PDF attachments.
 *
 * Safe to run again: it first removes what it made last time (files under the demo/ folders).
 * Nothing is written to the students' Change log.
 *
 * Run with: php artisan db:seed --class=DigitalDocsDemoSeeder
 */
class DigitalDocsDemoSeeder extends Seeder
{
    private const REQUEST_FOLDER = 'student-requests/demo';
    private const CONTRACT_FOLDER = 'student-contracts/demo';

    /** [type, status, days ago sent, leave days (long leave), reason] */
    private const REQUESTS = [
        ['drop_out', 'pending', 1, null, 'My family is moving to Siem Reap province and I need to work to support them.'],
        ['drop_out', 'pending', 2, null, 'ខ្ញុំត្រូវឈប់សិក្សាដើម្បីជួយការងាររបស់គ្រួសារ ដោយសារឪពុកមានជំងឺ។'],
        ['drop_out', 'pending', 4, null, 'I received a scholarship to study abroad starting next semester.'],
        ['drop_out', 'approved', 9, null, 'Financial difficulty: I cannot pay the tuition for this year.'],
        ['drop_out', 'approved', 15, null, 'ខ្ញុំបានរកឃើញការងារពេញម៉ោងនៅខេត្តបាត់ដំបង ហើយមិនអាចមករៀនបានទៀតទេ។'],
        ['drop_out', 'rejected', 12, null, 'I want to change to another university.'],
        ['long_leave', 'pending', 1, 60, 'I need surgery and the doctor asked me to rest for two months.'],
        ['long_leave', 'pending', 3, 30, 'ខ្ញុំត្រូវទៅធ្វើការងារស្ម័គ្រចិត្តនៅបរទេសរយៈពេលមួយខែ។'],
        ['long_leave', 'approved', 10, 90, 'Maternity leave. I will come back next semester.'],
        ['long_leave', 'approved', 20, 45, 'Internship in Singapore for my company.'],
        ['long_leave', 'rejected', 7, 14, 'I want to travel with my family during the exam period.'],
    ];

    /** [days ago, year level, semester, acknowledgement, promise, special reason] */
    private const CONTRACTS = [
        [
            3, 4, 1,
            'បោះបង់ការសិក្សាជំនាន់ទី២១ដោយសារធ្លាក់គ្រប់ឆ្នាំ។ ដោយស្នើចូលរៀនឡើងវិញជាមួយជំនាន់២៤ ឆ្នាំ១ឆមាស២ និងប្រឡងពិសេសឆ្នាំទី១ឆមាស១ចំនួន១មុខវិជ្ជា(History State institute of Cambodia) និងព្រមប្រឡងសងបញ្ចប់ការសិក្សាជូនសាលាវិញ (WEB DESIGN).',
            'និងត្រឡប់មករៀនសងវិញជាមួយជំនាន់២៤ ឆ្នាំ១ឆមាស២ នៅខែមេសា ឆ្នាំ២០២៧ និងប្រឡងពិសេស១មុខវិជ្ជាវិញ។ បើមិនដូច្នេះទេនិងធ្វើតាមគោលការណ៍គ្រប់ទាំងអស់ដោយស្ម័គ្រចិត្ត។',
            null,
        ],
        [
            6, 2, 2,
            'ខ្ញុំបានធ្លាក់មុខវិជ្ជាចំនួន២ (Accounting Principles និង Business Statistics) ក្នុងឆមាសទី១។',
            'ប្រឡងសងមុខវិជ្ជាទាំង២ ក្នុងវគ្គប្រឡងសងខែមីនា ឆ្នាំ២០២៧ និងចូលរៀនទៀងទាត់។',
            null,
        ],
        [
            11, 3, 1,
            'ខ្ញុំអវត្តមានច្រើនជាងការកំណត់ក្នុងឆមាសនេះ ដោយសារការងារ។',
            'ចូលរៀនឲ្យបានយ៉ាងតិច ៨០% នៃម៉ោងសិក្សា ហើយជូនដំណឹងការិយាល័យសិក្សាមុនពេលអវត្តមាន។',
            null,
        ],
        [
            18, 1, 2,
            'ខ្ញុំមិនទាន់បានបង់ថ្លៃសិក្សាឆមាសទី២ ទាន់ពេលកំណត់។',
            'បង់ថ្លៃសិក្សាឲ្យបានគ្រប់ចំនួនមុនថ្ងៃទី៣០ ខែមករា ឆ្នាំ២០២៧។',
            null,
        ],
        [
            25, 4, 2,
            'ខ្ញុំមិនទាន់បានដាក់សារណាបញ្ចប់ការសិក្សាតាមពេលកំណត់។',
            'ដាក់សារណាបញ្ចប់ការសិក្សាជូនការិយាល័យសិក្សាមុនខែមិថុនា ឆ្នាំ២០២៧។',
            null,
        ],
    ];

    public function run(): void
    {
        if (app()->isProduction()) {
            $this->command?->error('DigitalDocsDemoSeeder is for local development only.');

            return;
        }

        $students = Student::query()
            ->whereNotNull('name_kh')->whereNotNull('date_of_birth')->whereNotNull('phone')
            ->with(['major', 'batch', 'campus', 'shift'])
            ->inRandomOrder()
            ->limit(count(self::REQUESTS) + count(self::CONTRACTS))
            ->get();
        if ($students->count() < count(self::REQUESTS) + count(self::CONTRACTS)) {
            $this->command?->error('Not enough students with a Khmer name, birth date and phone. Import students first.');

            return;
        }

        $year = AcademicYear::query()->where('is_current', true)->first()
            ?? AcademicYear::firstOrCreate(['code' => '2025-2026'], [
                'name_en' => '2025-2026', 'start_date' => '2025-10-01', 'end_date' => '2026-09-30', 'is_current' => true,
            ]);
        $admin = User::query()->orderBy('id')->first();

        // Without model events: sample data must not fill the students' Change log.
        Model::withoutEvents(function () use ($students, $year, $admin) {
            $this->removePrevious();
            $this->makeRequests($students->take(count(self::REQUESTS))->values(), $admin);
            $this->makeContracts($students->slice(count(self::REQUESTS))->values(), $year, $admin);
        });

        $this->command?->info(sprintf('Made %d requests and %d contracts (on disk "%s").', count(self::REQUESTS), count(self::CONTRACTS) + 1, config('students.docs_disk')));
    }

    private function removePrevious(): void
    {
        StudentRequest::query()->where('attachment_path', 'like', self::REQUEST_FOLDER.'/%')->delete();
        StudentContract::query()->where('attachment_path', 'like', self::CONTRACT_FOLDER.'/%')->delete();
        StudentRequests::disk()->deleteDirectory(self::REQUEST_FOLDER);
        StudentRequests::disk()->deleteDirectory(self::CONTRACT_FOLDER);
    }

    private function makeRequests($students, ?User $admin): void
    {
        foreach (self::REQUESTS as $i => [$type, $status, $daysAgo, $leaveDays, $reason]) {
            $student = $students[$i];
            $sent = Carbon::now()->subDays($daysAgo)->setTime(8 + $i % 8, 10 + $i * 3 % 50);
            $account = StudentPortalAccount::firstOrCreate(['student_code' => StudentPortalAccount::normalizeCode($student->student_code)]);
            $path = $this->writePdf(self::REQUEST_FOLDER, 'Signed request letter - '.$student->name_en);

            $request = new StudentRequest([
                'type' => $type,
                'student_id' => $student->id,
                'portal_account_id' => $account->id,
                // Every third one: the student typed a new phone, to show the "phone changed" note.
                'phone' => $i % 3 === 0 ? '0'.random_int(10, 99).' '.random_int(100, 999).' '.random_int(100, 999) : $student->phone,
                'request_date' => $sent->toDateString(),
                'return_date' => $leaveDays ? $sent->copy()->addDays($leaveDays)->toDateString() : null,
                'reason' => $reason,
                'attachment_path' => $path,
                'attachment_name' => 'request-letter.pdf',
                'attachment_mime' => 'application/pdf',
                'attachment_size' => StudentRequests::disk()->size($path),
                'acknowledged_at' => $sent,
                'status' => $status,
            ]);
            if ($status !== StudentRequest::STATUS_PENDING) {
                $request->fill([
                    'decided_by_name' => $i % 2 ? 'Dr. Chan Vanna' : 'Mr. Sok Pisey',
                    'decided_by' => $admin?->id,
                    'decided_at' => $sent->copy()->addDays(2),
                    'decision_note' => $status === StudentRequest::STATUS_REJECTED ? 'Please come to the academic office with your parent to discuss.' : null,
                ]);
            }
            $request->forceFill(['public_token' => Str::random(40), 'created_at' => $sent, 'updated_at' => $sent])->save();
            $request->assignReference();
        }
    }

    private function makeContracts($students, AcademicYear $year, ?User $admin): void
    {
        foreach (self::CONTRACTS as $i => [$daysAgo, $yearLevel, $semester, $acknowledgement, $promise]) {
            $this->makeContract($students[$i], $year, $admin, $daysAgo, $yearLevel, $semester, $acknowledgement, $promise, null);
        }

        // A special case: a second contract for the first student.
        [, , , $acknowledgement] = self::CONTRACTS[1];
        $this->makeContract($students[0], $year, $admin, 1, 4, 2, $acknowledgement, 'ប្រឡងសងមុខវិជ្ជាដែលនៅសល់ ហើយបញ្ចប់ការសិក្សាជាមួយជំនាន់២៤។', 'Re-joined with batch 24; new terms agreed with the head of the academic office.');
    }

    private function makeContract(Student $student, AcademicYear $year, ?User $admin, int $daysAgo, int $yearLevel, int $semester, string $acknowledgement, string $promise, ?string $special): void
    {
        $date = Carbon::now()->subDays($daysAgo)->setTime(9, 30);
        $path = $this->writePdf(self::CONTRACT_FOLDER, 'Score record - '.$student->name_en);

        $contract = new StudentContract([
            'student_id' => $student->id,
            'academic_year_id' => $year->id,
            'year_level' => $yearLevel,
            'semester' => $semester,
            'phone' => $student->phone,
            'contract_date' => $date->toDateString(),
            'acknowledgement' => $acknowledgement,
            'promise' => $promise,
            'snapshot' => StudentContracts::snapshot($student),
            'attachment_path' => $path,
            'attachment_name' => Str::upper(Str::replace(' ', '', $student->name_en)).'-score-record.pdf',
            'attachment_mime' => 'application/pdf',
            'attachment_size' => StudentRequests::disk()->size($path),
            'is_special' => $special !== null,
            'special_reason' => $special,
            'created_by' => $admin?->id,
        ]);
        $contract->forceFill(['created_at' => $date, 'updated_at' => $date])->save();
        $contract->assignReference();
    }

    /** A one-page PDF with one line of text, so "open attachment" shows something. */
    private function writePdf(string $folder, string $text): string
    {
        $text = str_replace(['\\', '(', ')'], ['\\\\', '\\(', '\\)'], Str::ascii($text));
        $stream = "BT /F1 18 Tf 72 720 Td ({$text}) Tj ET\nBT /F1 11 Tf 72 690 Td (Sample file made by DigitalDocsDemoSeeder.) Tj ET";
        $objects = [
            '<< /Type /Catalog /Pages 2 0 R >>',
            '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
            '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
            '<< /Length '.strlen($stream)." >>\nstream\n{$stream}\nendstream",
            '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
        ];
        $pdf = "%PDF-1.4\n";
        $offsets = [];
        foreach ($objects as $n => $body) {
            $offsets[] = strlen($pdf);
            $pdf .= ($n + 1)." 0 obj\n{$body}\nendobj\n";
        }
        $xref = strlen($pdf);
        $pdf .= "xref\n0 ".(count($objects) + 1)."\n0000000000 65535 f \n";
        foreach ($offsets as $offset) {
            $pdf .= sprintf("%010d 00000 n \n", $offset);
        }
        $pdf .= 'trailer << /Size '.(count($objects) + 1)." /Root 1 0 R >>\nstartxref\n{$xref}\n%%EOF";

        $path = $folder.'/'.Str::random(40).'.pdf';
        if (! StudentRequests::disk()->put($path, $pdf)) {
            throw new \RuntimeException("Could not write {$path}.");
        }

        return $path;
    }
}
