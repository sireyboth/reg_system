<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\CertificateRecord;
use App\Models\Faculty;
use App\Models\Letter;
use App\Models\Major;
use App\Models\Student;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** letters:link-certificate-records: old letters (student_id only) get a certificate record by Student ID, never by guessing. */
class LinkLettersToRecordsTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private Major $major;

    private int $n = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->allowEveryDocument();
        $this->major = Major::create(['code' => 'CS', 'name_en' => 'Computer Science', 'faculty_id' => Faculty::create(['code' => 'F', 'name_en' => 'Science'])->id]);
        Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork']);
        Batch::create(['code' => 'B20', 'name_en' => 'Batch 20', 'start_year' => 2020]);
    }

    private function student(string $code, ?Major $major = null): Student
    {
        return Student::factory()->create(['student_code' => $code, 'major_id' => ($major ?? $this->major)->id, 'campus_id' => Campus::first()->id, 'batch_id' => Batch::first()->id]);
    }

    private function oldLetter(Student $student, string $type = 'transcript', string $status = 'done', ?string $major = null): Letter
    {
        return Letter::create([
            'year' => 2025, 'number' => ++$this->n, 'letter_type' => $type, 'student_id' => $student->id, 'status' => $status,
            'campus_id' => Campus::first()->id, 'snap_major' => $major,
        ]);
    }

    public function test_dry_run_lists_matches_and_unmatched_and_changes_nothing(): void
    {
        $matched = $this->student('0022909');
        $none = $this->student('111');
        $record = CertificateRecord::create(['student_code' => '0022909', 'en_surname' => 'Sok']);
        // "22909" is a different ID from "0022909": nothing is normalized.
        $unpadded = $this->student('22909');
        $a = $this->oldLetter($matched);
        $b = $this->oldLetter($none);
        $c = $this->oldLetter($unpadded);

        $this->artisan('letters:link-certificate-records --dry-run')
            ->expectsOutputToContain('1 letter(s) can be linked.')
            ->expectsOutputToContain('2 letter(s) cannot be matched')
            ->expectsOutputToContain('no certificate record has Student ID 111')
            ->expectsOutputToContain('Dry run: nothing was changed.')
            ->assertExitCode(0);

        $this->assertNull($a->fresh()->certificate_record_id);
        $this->assertNull($b->fresh()->certificate_record_id);
        $this->assertNull($c->fresh()->certificate_record_id);
        $this->assertNotNull($record);
    }

    public function test_it_links_by_exact_student_id_is_safe_to_run_twice_and_keeps_everything_else(): void
    {
        $student = $this->student('0022909');
        $record = CertificateRecord::create(['student_code' => '0022909', 'en_surname' => 'Sok']);
        $letter = $this->oldLetter($student);
        $before = $letter->fresh()->only(['status', 'number', 'snap_major', 'updated_at']);

        $this->artisan('letters:link-certificate-records')->expectsOutputToContain('Linked 1 letter(s).')->assertExitCode(0);
        $this->assertSame($record->id, $letter->fresh()->certificate_record_id);
        $this->assertSame($student->id, $letter->fresh()->student_id); // kept
        $this->assertEquals($before, $letter->fresh()->only(['status', 'number', 'snap_major', 'updated_at']));

        $this->artisan('letters:link-certificate-records')->expectsOutputToContain('0 letter(s) can be linked.')->expectsOutputToContain('Linked 0 letter(s).')->assertExitCode(0);
    }

    public function test_a_letter_that_is_already_linked_is_not_moved(): void
    {
        $student = $this->student('0022909');
        $first = CertificateRecord::create(['student_code' => '0022909']);
        $other = CertificateRecord::create(['student_code' => '999']);
        $letter = $this->oldLetter($student);
        $letter->update(['certificate_record_id' => $other->id]);

        $this->artisan('letters:link-certificate-records')->expectsOutputToContain('0 letter(s) can be linked.')->assertExitCode(0);
        $this->assertSame($other->id, $letter->fresh()->certificate_record_id);
        $this->assertNotNull($first);
    }

    public function test_it_does_not_guess_when_several_records_share_the_id_or_the_major_differs(): void
    {
        $dup = $this->student('100');
        CertificateRecord::create(['student_code' => '100']);
        CertificateRecord::create(['student_code' => '100']); // old duplicate: the unique rule only applies to new saves
        $differs = $this->student('200');
        CertificateRecord::create(['student_code' => '200', 'major' => 'Law']);
        $a = $this->oldLetter($dup);
        $b = $this->oldLetter($differs, major: 'Computer Science');

        $this->artisan('letters:link-certificate-records')
            ->expectsOutputToContain('several certificate records have Student ID 100')
            ->expectsOutputToContain('differs from')
            ->expectsOutputToContain('Linked 0 letter(s).')
            ->assertExitCode(0);
        $this->assertNull($a->fresh()->certificate_record_id);
        $this->assertNull($b->fresh()->certificate_record_id);
    }

    public function test_it_never_gives_one_record_two_live_one_time_letters(): void
    {
        // The same ID in two majors is two students, so two Foundations; one record cannot hold both.
        $law = Major::create(['code' => 'LAW', 'name_en' => 'Law', 'faculty_id' => $this->major->faculty_id]);
        $s1 = $this->student('300');
        $s2 = $this->student('300', $law);
        $record = CertificateRecord::create(['student_code' => '300']);
        $a = $this->oldLetter($s1, 'foundation');
        $b = $this->oldLetter($s2, 'foundation');
        $cancelled = $this->oldLetter($s2, 'foundation', 'cancelled');
        $transcript = $this->oldLetter($s2, 'transcript'); // not a one-time type: fine

        $this->artisan('letters:link-certificate-records')->expectsOutputToContain('more than one live foundation')->assertExitCode(0);

        $this->assertNull($a->fresh()->certificate_record_id);
        $this->assertNull($b->fresh()->certificate_record_id);
        $this->assertSame($record->id, $cancelled->fresh()->certificate_record_id);
        $this->assertSame($record->id, $transcript->fresh()->certificate_record_id);
    }

    public function test_a_live_one_time_letter_already_on_the_record_blocks_linking_another(): void
    {
        $student = $this->student('400');
        $record = CertificateRecord::create(['student_code' => '400']);
        $this->oldLetter($student, 'foundation')->update(['certificate_record_id' => $record->id]);
        $second = $this->oldLetter($student, 'foundation');

        $this->artisan('letters:link-certificate-records')->assertExitCode(0);
        $this->assertNull($second->fresh()->certificate_record_id);
    }
}
