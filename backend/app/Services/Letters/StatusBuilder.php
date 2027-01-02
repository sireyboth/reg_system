<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\Major;
use App\Models\Student;
use App\Services\Certificates\CertificateRecordData;
use App\Services\Certificates\CertificateScores;
use App\Services\IdCards\CardValidity;
use Illuminate\Validation\ValidationException;

/**
 * The content of the printed Student Status Certification of a Status Certification letter.
 *
 * The person's details always come from the letter's snapshot (snap_* columns). What is specific to this paper (year,
 * semester, academic year, degree, Khmer major, lunar date, issue date, Khmer signer name) is worked out the first
 * time it is needed and then frozen in letters.snap_status, so editing the record later cannot change an issued
 * certificate. Same idea as TranscriptBuilder.
 */
class StatusBuilder
{
    /**
     * The fields staff may correct on the print page before the first print (or when refreshing). The signer is NOT
     * one: it is typed once, in Take number / Edit letter, and the paper always reads it from the letter.
     */
    public const EDITABLE = ['lunar_date', 'academic_year', 'major_kh'];

    public function __construct(private CertificateRecordData $data, private CertificateScores $scores) {}

    public function assertPrintable(Letter $letter): CertificateRecord
    {
        if ($letter->letter_type !== 'status_certification' || $letter->status === 'cancelled') {
            throw ValidationException::withMessages(['letter' => ['Only a Status Certification letter that is not cancelled can be printed.']]);
        }
        if (! $letter->certificateRecord) {
            throw ValidationException::withMessages(['letter' => ['This letter is not linked to a certificate record.']]);
        }

        return $letter->certificateRecord;
    }

    /** Years of the record's degree (Bachelor 4, Associate 2). */
    public function programYears(CertificateRecord $record): int
    {
        return intdiv($this->scores->maxSemester($record->degree), 2);
    }

    /** Paid through, as a semester number (Y4S2 = 8). The same value CertificateEligibility uses. */
    private function paidThrough(CertificateRecord $record): int
    {
        return (int) $this->data->evaluate($record)['paid_through'];
    }

    /** The year level the student is in now: the year of the last paid semester (paid through Y4S2 -> 4). */
    public function currentYear(CertificateRecord $record): int
    {
        return max(1, min($this->programYears($record), intdiv($this->paidThrough($record) + 1, 2)));
    }

    /**
     * Checks the year chosen in Take number and returns it (the current year when none was chosen).
     *
     * TEMPORARY RULE: only the student's CURRENT year may be certified. The registrar has not yet decided the wording
     * for past years. A dropout is certified for the last year they paid (see droppedOut). To allow other years later, change only this method.
     */
    public function resolveYear(CertificateRecord $record, ?int $year): int
    {
        if ($record->kind() === null) {
            throw ValidationException::withMessages(['status_year' => ['Set the degree on the certificate record first.']]);
        }
        $current = $this->currentYear($record);
        $year ??= $current;
        if ($year < 1 || $year > $this->programYears($record)) {
            throw ValidationException::withMessages(['status_year' => ['This degree has years 1 to '.$this->programYears($record).'.']]);
        }
        if ($year !== $current) {
            throw ValidationException::withMessages(['status_year' => ["A Status Certification can only be printed for the student's current year (year {$current}). Other years are not allowed yet."]]);
        }
        if ($this->paidThrough($record) < $year * 2 - 1) {
            throw ValidationException::withMessages(['status_year' => ['Semester I of year '.$year.' is not paid yet.']]);
        }

        return $year;
    }

    /**
     * Whether the student dropped out: the status of their current semester in the main list is Dropout (Deferred and
     * Campus Move Out are not). The record is typed by hand and not linked to the main list, so it is found by student
     * ID. Someone who left and came back has several registrations: the record's own batch and major decide, and when
     * they match none, every registration must be a dropout. Not in the main list = not a dropout.
     */
    private function droppedOut(CertificateRecord $record): bool
    {
        if (blank($record->student_code)) {
            return false;
        }
        $same = fn (?string $typed, ?string ...$names) => filled($typed)
            && in_array(mb_strtolower(trim($typed)), array_map(fn ($n) => mb_strtolower(trim((string) $n)), $names), true);

        $all = CardValidity::withCurrentStatus(Student::query())->with(['batch', 'major'])->where('student_code', trim($record->student_code))->get();
        $own = $all->filter(fn (Student $s) => $same($record->batch, $s->batch?->code, $s->batch?->name_en) && $same($record->major, $s->major?->name_en, $s->major?->code));
        $registrations = $own->isNotEmpty() ? $own : $all;

        return $registrations->isNotEmpty() && $registrations->every(fn (Student $s) => CardValidity::currentStatus($s) === 'dropout');
    }

    /** First 4-digit year of the intake's academic year ("2022-2026"), else of the batch; null when neither has one. */
    private function startYear(?string $academicYear, ?string $batch): ?int
    {
        foreach ([$academicYear, $batch] as $text) {
            if (preg_match('/(?<!\d)(\d{4})(?!\d)/', (string) $text, $m)) {
                return (int) $m[1];
            }
        }

        return null;
    }

    /**
     * The Khmer major the paper will print, shown beside the English one in Take number so a gap is seen before a number
     * is taken. Null = not in Academic Setup: it would have to be typed on the print page.
     *
     * @return array{major_kh: ?string}
     */
    public function hints(CertificateRecord $record): array
    {
        return ['major_kh' => $this->majorKhmer($record->major)];
    }

    /**
     * What the paper says, from the record's current state plus the staff's corrections.
     *
     * @param  array<string, ?string>  $overrides  keys of self::EDITABLE
     */
    public function build(Letter $letter, array $overrides = []): array
    {
        $record = $this->assertPrintable($letter);
        $year = $this->resolveYear($record, $letter->status_year);
        $p = $letter->person();

        // The semester certified: paid through, but never beyond this year's second semester.
        $semester = min($this->paidThrough($record), $year * 2) - ($year - 1) * 2;

        $start = $this->startYear($p['academic_year'], $p['batch']);
        $issue = $letter->issue_date?->toDateString() ?? now(config('students.letters.timezone'))->toDateString();
        $kind = CertificateRecord::degreeKind($p['degree']);
        $text = fn (string $key, ?string $fallback) => filled($overrides[$key] ?? null) ? trim($overrides[$key]) : $fallback;

        // គល់បញ្ជីចេញ ticked = the student finished the whole degree: the paper says so, for the LAST year of the program.
        $completed = (bool) $record->in_register_out;
        $shownYear = $completed ? $this->programYears($record) : $year;

        return [
            'year' => $shownYear,
            'semester' => $semester,
            'completed' => $completed,
            // A finished degree stays finished, whatever the main list says.
            'dropped_out' => ! $completed && $this->droppedOut($record),
            'academic_year' => $text('academic_year', $start ? ($start + $shownYear - 1).'-'.($start + $shownYear) : null),
            'degree_en' => $kind ? config("students.certificates.degrees.{$kind}.en_print") : null,
            'degree_kh' => $kind ? config("students.certificates.degrees.{$kind}.kh") : null,
            'major_kh' => $text('major_kh', $this->majorKhmer($p['major'])),
            'lunar_date' => $text('lunar_date', KhmerCalendar::lunarDate($issue)),
            'issue_date' => $issue,
            'signer_name_kh' => $letter->signer_name_kh,
        ];
    }

    /** Khmer name of the major from Academic Setup, matched by its English name; null when not found. */
    private function majorKhmer(?string $major): ?string
    {
        if (blank($major)) {
            return null;
        }

        return Major::whereRaw('lower(name_en) = ?', [mb_strtolower(trim($major))])->whereNotNull('name_kh')->value('name_kh');
    }

    /** The page's data: the saved content after the first print, otherwise the live one (not saved). */
    public function view(Letter $letter, array $overrides = []): array
    {
        $this->assertPrintable($letter);
        $frozen = $letter->snap_status !== null;
        $c = $letter->snap_status ?? $this->build($letter, $overrides);
        $p = $letter->person();

        return [
            'reference' => $letter->reference(),
            'status' => $letter->status,
            'frozen' => $frozen,
            'can_refresh' => $letter->status !== 'done',
            'signer_position_name' => config("students.letters.signer_positions.{$letter->signer_position}.en"),
            'signer_title' => LetterSigner::title($letter->signer_position),
            'signer_name' => $letter->signer_name,
            'content' => $c,
            'person' => $this->person($p),
            'lines' => $this->lines($letter, $c, $p),
        ];
    }

    /** The person block printed by the Status Certification and the Provisional Certificate, from a letter's snapshot. */
    public function person(array $p): array
    {
        $sex = strtolower(trim((string) $p['sex']));
        $isMale = in_array($sex, ['m', 'male'], true);

        return [
            'name_kh' => $p['name_kh'], 'name_en' => mb_strtoupper(trim($p['en_surname'].' '.$p['en_given_name'])),
            'sex_kh' => $isMale ? 'ប្រុស' : 'ស្រី', 'sex_en' => $isMale ? 'Male' : 'Female',
            'student_code' => $p['student_code'], 'nationality' => $p['nationality'],
            'place_of_birth_kh' => $p['place_of_birth_kh'], 'place_of_birth_en' => $p['place_of_birth_en'],
            'current_address_kh' => $p['current_address_kh'], 'current_address_en' => $p['current_address_en'],
            'major_en' => $p['major'],
        ];
    }

    /**
     * Every line of the paper as text. `**bold**` marks the words printed bold (Muol Light in Khmer, bold Times in
     * English). The wording lives here, in one place; the page only chooses fonts and layout.
     */
    private function lines(Letter $letter, array $c, array $p): array
    {
        $k = fn ($v) => KhmerCalendar::digits($v);
        $dob = $p['date_of_birth'];
        $issue = $c['issue_date'];
        // Letters saved before a wording existed have no flag for it.
        $wording = match (true) {
            $c['completed'] ?? false => 'completed',
            $c['dropped_out'] ?? false => 'dropped_out',
            default => 'studying',
        };

        return [
            'number' => 'លេខ: '.$k(sprintf('%04d', $letter->number)).'/'.$k(sprintf('%02d', $letter->year % 100)).' ស.វ/ក.ស',
            'kh_dob' => $dob ? KhmerCalendar::longDate($dob) : null,
            'en_dob' => $dob ? KhmerCalendar::englishDate($dob) : null,
            'kh_paragraph' => match ($wording) {
                'completed' => 'បានបញ្ចប់គ្រប់មុខវិជ្ជាដោយជោគជ័យក្នុងឆ្នាំទី'.$k($c['year'])." ថ្នាក់ **{$c['degree_kh']}** ឯកទេស **{$c['major_kh']}** ឆ្នាំសិក្សា ".$k($c['academic_year']).' នៅ **សាកលវិទ្យាល័យវេស្ទើន** ពិតប្រាកដមែន។',
                'dropped_out' => 'ជានិស្សិតដែលបានសិក្សាត្រឹមឆ្នាំទី'.$k($c['year']).' ឆមាសទី'.$k($c['semester'])." ថ្នាក់ **{$c['degree_kh']}** ឯកទេស **{$c['major_kh']}** ឆ្នាំសិក្សា ".$k($c['academic_year']).' នៅ **សាកលវិទ្យាល័យវេស្ទើន** ពិតប្រាកដមែន។',
                'studying' => "ជានិស្សិតកំពុងសិក្សាថ្នាក់ **{$c['degree_kh']}** ឯកទេស **{$c['major_kh']}** ឆ្នាំទី".$k($c['year']).' ឆមាសទី'.$k($c['semester']).' ឆ្នាំសិក្សា '.$k($c['academic_year']).' នៅ **សាកលវិទ្យាល័យវេស្ទើន** ពិតប្រាកដមែន។',
            },
            'en_paragraph' => match ($wording) {
                'completed' => "has successfully completed all the required courses of year {$c['year']} of **{$c['degree_en']} Degree**, majoring in **{$p['major']}**, {$c['academic_year']}, at **WESTERN UNIVERSITY**.",
                'dropped_out' => "has finished year {$c['year']}, semester {$c['semester']}, **{$c['degree_en']} Degree**, majoring in **{$p['major']}**, {$c['academic_year']}, at **WESTERN UNIVERSITY**.",
                'studying' => "is currently pursuing year {$c['year']}, semester {$c['semester']} **{$c['degree_en']} Degree**, majoring in **{$p['major']}**, {$c['academic_year']}, at **WESTERN UNIVERSITY**.",
            },
            'lunar_date' => $c['lunar_date'],
            'kh_issue_date' => 'រាជធានីភ្នំពេញ '.KhmerCalendar::longDate($issue),
            'en_issue_date' => 'Phnom Penh, '.KhmerCalendar::englishDate($issue),
        ];
    }

    /** First print: saves the content (once) and the print date. Later calls change nothing. */
    public function freeze(Letter $letter, ?int $userId, array $overrides = []): void
    {
        $this->assertPrintable($letter);
        $changes = [];
        if ($letter->snap_status === null) {
            $changes['snap_status'] = $this->completeOrFail($this->build($letter, $overrides));
        }
        if ($letter->printed_at === null) {
            $changes['printed_at'] = now(config('students.letters.timezone'))->toDateString();
        }
        if ($changes) {
            $letter->update([...$changes, 'updated_by' => $userId]);
        }
    }

    /** Rebuilds the saved content from the record. Only while the letter is not Done: a Done certificate was issued. */
    public function refresh(Letter $letter, ?int $userId, array $overrides = []): void
    {
        $this->assertPrintable($letter);
        if ($letter->status === 'done') {
            throw ValidationException::withMessages(['status' => ['A Done certificate cannot be refreshed. Move it back to in progress first.']]);
        }
        $letter->update(['snap_status' => $this->completeOrFail($this->build($letter, $overrides)), 'updated_by' => $userId]);
    }

    /** Nothing is guessed: a value that cannot be found must be typed on the page before the paper is printed. */
    private function completeOrFail(array $content): array
    {
        $labels = ['academic_year' => 'Academic year', 'major_kh' => 'Khmer major name', 'degree_kh' => 'Degree'];
        $errors = [];
        foreach ($labels as $key => $label) {
            if (blank($content[$key])) {
                $errors[$key] = ["{$label} is required: type it on the page."];
            }
        }
        if ($errors) {
            throw ValidationException::withMessages($errors);
        }

        return $content;
    }
}
