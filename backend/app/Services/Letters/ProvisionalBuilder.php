<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\Major;
use Illuminate\Validation\ValidationException;

/**
 * The content of the printed Provisional Certificate (Pro. Certificate-AA / Pro. Certificate-BA letters).
 *
 * Same idea as StatusBuilder: the person's details come from the letter's snapshot (snap_* columns); what is specific to
 * this paper (degree, Khmer major, lunar date, exam date, issue date, Khmer signer name) is worked out the first time
 * it is needed and then frozen in letters.snap_provisional, so editing the record later cannot change an issued
 * certificate. Whether a student MAY get one (degree, គល់បញ្ជីចេញ, paid and passed) is CertificateEligibility's job,
 * checked when the number is taken.
 */
class ProvisionalBuilder
{
    /** Letter type => the degree kind (config students.certificates.degrees) the paper is for. */
    private const TYPES = ['pro_certificate_aa' => 'associate', 'pro_certificate_ba' => 'bachelor'];

    /** What staff may correct on the print page before the first print. The signer is typed in Take number / Edit letter. */
    public const EDITABLE = ['lunar_date', 'major_kh', 'exam_date'];

    public function __construct(private StatusBuilder $status) {}

    public function assertPrintable(Letter $letter): CertificateRecord
    {
        if (! isset(self::TYPES[$letter->letter_type]) || $letter->status === 'cancelled') {
            throw ValidationException::withMessages(['letter' => ['Only a Pro. Certificate letter that is not cancelled can be printed.']]);
        }
        $record = $letter->certificateRecord;
        if (! $record) {
            throw ValidationException::withMessages(['letter' => ['This letter is not linked to a certificate record.']]);
        }
        if ($record->kind() !== self::TYPES[$letter->letter_type]) {
            throw ValidationException::withMessages(['letter' => ['The record\'s degree does not match this certificate type.']]);
        }

        return $record;
    }

    /**
     * What the paper says, from the record's current state plus the staff's corrections.
     *
     * @param  array<string, ?string>  $overrides  keys of self::EDITABLE
     */
    public function build(Letter $letter, array $overrides = []): array
    {
        $record = $this->assertPrintable($letter);
        $p = $letter->person();
        $kind = self::TYPES[$letter->letter_type];
        $issue = $letter->issue_date?->toDateString() ?? now(config('students.letters.timezone'))->toDateString();
        $text = fn (string $key, ?string $fallback) => filled($overrides[$key] ?? null) ? trim($overrides[$key]) : $fallback;

        $exam = $text('exam_date', $record->exam_date?->toDateString());

        return [
            'degree_en' => config("students.certificates.degrees.{$kind}.en_print"),
            'degree_kh' => config("students.certificates.degrees.{$kind}.kh"),
            'major_kh' => $text('major_kh', $this->majorKhmer($p['major'])),
            'exam_date' => $exam ? date('Y-m-d', strtotime($exam)) : null,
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
        $frozen = $letter->snap_provisional !== null;
        $c = $letter->snap_provisional ?? $this->build($letter, $overrides);
        $p = $letter->person();

        return [
            'reference' => $letter->reference(),
            'status' => $letter->status,
            'frozen' => $frozen,
            'can_refresh' => $letter->status !== 'done',
            'signer_title' => LetterSigner::title($letter->signer_position),
            'signer_name' => $letter->signer_name,
            'content' => $c,
            'person' => $this->status->person($p),
            'lines' => $this->lines($letter, $c, $p),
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
        $exam = $c['exam_date'] ?? null;

        return [
            'number' => 'លេខ: '.$k(sprintf('%04d', $letter->number)).'/'.$k(sprintf('%02d', $letter->year % 100)).' ស.វ/ក.ស',
            'kh_dob' => $dob ? KhmerCalendar::longDate($dob) : null,
            'en_dob' => $dob ? KhmerCalendar::englishDate($dob) : null,
            'kh_paragraph' => "បានបំពេញគ្រប់លក្ខខណ្ឌជាស្ថាពរ របស់សាកលវិទ្យាល័យ ដើម្បីទទួលសញ្ញាបត្រ **{$c['degree_kh']}** ឯកទេស **{$c['major_kh']}** ។",
            'en_paragraph' => "has successfully fulfilled all the requirements of the university to be awarded the **{$c['degree_en']} Degree**, majoring in **{$p['major']}**.",
            'kh_exam' => $exam ? 'សម័យប្រឡង '.KhmerCalendar::longDate($exam) : null,
            'en_exam' => $exam ? 'Date of comprehensive exam: '.KhmerCalendar::englishDate($exam) : null,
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
        if ($letter->snap_provisional === null) {
            $changes['snap_provisional'] = $this->completeOrFail($this->build($letter, $overrides));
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
        $letter->update(['snap_provisional' => $this->completeOrFail($this->build($letter, $overrides)), 'updated_by' => $userId]);
    }

    /** Nothing is guessed: a value that cannot be found must be typed on the page before the paper is printed. */
    private function completeOrFail(array $content): array
    {
        $labels = ['exam_date' => 'Exam date', 'major_kh' => 'Khmer major name', 'degree_kh' => 'Degree'];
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
