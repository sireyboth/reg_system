<?php

namespace Tests\Feature;

use App\Models\CertificateSubjectResult;
use App\Models\Course;
use App\Models\Province;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Academic Setup > Courses, courses created while saving scores, the autocomplete search and the backfill command. */
class CoursesTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function save(array $rows, array $over = [], ?int $id = null)
    {
        $payload = [
            'student_code' => $over['student_code'] ?? '000'.random_int(1000, 9999), 'en_surname' => 'Sok', 'en_given_name' => 'Dara', 'gender' => 'M',
            'place_of_birth_province_id' => Province::where('code', 'PHNOM_PENH')->value('id'), 'batch' => 'B20', 'major' => 'Computer Science', 'degree' => 'Bachelor',
            'semesters' => [1 => $rows], ...$over,
        ];

        return $id
            ? $this->actingAs($this->admin)->putJson("/api/certificate-records/{$id}", $payload)
            : $this->actingAs($this->admin)->postJson('/api/certificate-records', $payload);
    }

    private function row(string $code, string $title, float $credits = 3, ?float $score = 80): array
    {
        return ['code' => $code, 'title' => $title, 'credits' => $credits, 'score' => $score];
    }

    public function test_new_code_creates_a_course_and_links_the_score(): void
    {
        $res = $this->save([$this->row(' eng 102 ', 'English  II', 3)])->assertCreated();

        $course = Course::where('code', 'ENG102')->firstOrFail();
        $this->assertSame('English II', $course->title);
        $this->assertSame('score_input', $course->source);
        $this->assertSame($this->admin->id, $course->created_by);
        $res->assertJsonPath('courses.created', ['ENG102'])->assertJsonPath('courses.notices', []);

        // The text typed on the score row is kept exactly as entered; course_id is only an extra link.
        $score = CertificateSubjectResult::firstOrFail();
        $this->assertSame($course->id, $score->course_id);
        $this->assertSame('eng 102', $score->code); // the framework trims request strings; nothing else is changed
    }

    public function test_same_code_saved_five_times_is_one_course(): void
    {
        foreach (['ENG102', ' eng102 ', 'Eng 102', 'ENG102', 'eng102'] as $code) {
            $this->save([$this->row($code, 'English II')])->assertCreated();
        }

        $this->assertSame(1, Course::count());
        $this->assertSame(5, CertificateSubjectResult::where('course_id', Course::first()->id)->count());
    }

    public function test_same_code_in_one_save_creates_one_course(): void
    {
        $res = $this->save([$this->row('ENG102', 'English II'), $this->row('eng102', 'English II')])->assertCreated();

        $this->assertSame(1, Course::count());
        $res->assertJsonPath('courses.created', ['ENG102']);
    }

    public function test_different_title_keeps_the_saved_title_and_returns_a_notice(): void
    {
        Course::create(['code' => 'ENG102', 'title' => 'English 2', 'credits' => 3, 'source' => 'manual']);

        $res = $this->save([$this->row('ENG102', 'English II', 4)])->assertCreated();

        $this->assertSame('English 2', Course::first()->title);
        $this->assertEquals(3, Course::first()->credits);
        $res->assertJsonPath('courses.created', [])
            ->assertJsonPath('courses.notices.0', ['code' => 'ENG102', 'saved_title' => 'English 2', 'pasted_title' => 'English II']);
        // What was typed stays on the score row.
        $this->assertSame('English II', CertificateSubjectResult::first()->title);
    }

    public function test_titles_that_differ_only_by_case_or_spaces_give_no_notice(): void
    {
        Course::create(['code' => 'ENG102', 'title' => 'English  II', 'credits' => 3, 'source' => 'manual']);

        $this->save([$this->row('ENG102', ' english ii ')])->assertCreated()->assertJsonPath('courses.notices', []);
    }

    public function test_every_mismatch_is_listed(): void
    {
        Course::create(['code' => 'ENG102', 'title' => 'English 2', 'credits' => 3, 'source' => 'manual']);
        Course::create(['code' => 'MTH101', 'title' => 'Math 1', 'credits' => 3, 'source' => 'manual']);

        $res = $this->save([$this->row('ENG102', 'English II'), $this->row('MTH101', 'Mathematics I')])->assertCreated();

        $this->assertCount(2, $res->json('courses.notices'));
    }

    public function test_failed_save_leaves_no_course_behind(): void
    {
        // The second row has no title: validation fails before anything is written.
        $this->save([$this->row('NEW101', 'New Course'), ['code' => 'NEW102', 'title' => '', 'credits' => 3]])->assertUnprocessable();
        $this->assertSame(0, Course::count());

        // A failure AFTER the courses were created (inside the transaction): the retake points at a row that
        // does not exist, so the score save is refused and the new course and the record are rolled back with it.
        $this->save([$this->row('NEW101', 'New Course'), ['title' => 'Retake', 'credits' => 3, 'retake_of_id' => 99999]])->assertUnprocessable();
        $this->assertSame(0, Course::count());
        $this->assertSame(0, CertificateSubjectResult::count());
    }

    public function test_editing_an_unchanged_row_gives_no_notice_and_a_blank_code_has_no_course(): void
    {
        $id = $this->save([$this->row('ENG102', 'English II'), ['code' => '', 'title' => 'No code', 'credits' => 3]], ['student_code' => '0001'])->assertCreated()->json('data.id');
        Course::first()->update(['title' => 'English 2']); // renamed on the Courses page afterwards

        $rows = $this->actingAs($this->admin)->getJson("/api/certificate-records/{$id}")->json('data.semesters.1');
        $res = $this->save($rows, ['student_code' => '0001'], $id)->assertOk();

        $res->assertJsonPath('courses.notices', []);
        $this->assertSame(1, Course::count());
        $this->assertNull(CertificateSubjectResult::where('title', 'No code')->first()->course_id);
    }

    public function test_search_orders_exact_code_then_prefix_then_title_and_limits_to_ten(): void
    {
        Course::create(['code' => 'XENG1', 'title' => 'Engineering Basics', 'credits' => 3, 'source' => 'manual']);
        Course::create(['code' => 'ENG102', 'title' => 'English II', 'credits' => 3, 'source' => 'manual']);
        Course::create(['code' => 'ENG', 'title' => 'English Intro', 'credits' => 2, 'source' => 'manual']);
        Course::create(['code' => 'ENG101', 'title' => 'English I', 'credits' => 3, 'source' => 'manual']);

        $codes = $this->actingAs($this->admin)->getJson('/api/courses/search?q=eng')->assertOk()->json('data.*.code');
        $this->assertSame(['ENG', 'ENG101', 'ENG102', 'XENG1'], $codes);

        foreach (range(1, 14) as $n) {
            Course::create(['code' => 'ABC'.str_pad($n, 3, '0', STR_PAD_LEFT), 'title' => 'Algebra '.$n, 'credits' => 3, 'source' => 'manual']);
        }
        $res = $this->actingAs($this->admin)->getJson('/api/courses/search?q=abc')->assertOk();
        $this->assertCount(10, $res->json('data'));
        $this->assertEqualsCanonicalizing(['id', 'code', 'title', 'credits'], array_keys($res->json('data.0')));

        $this->actingAs($this->admin)->getJson('/api/courses/search?q=basics')->assertJsonPath('data.0.code', 'XENG1');
    }

    public function test_search_needs_login(): void
    {
        $this->getJson('/api/courses/search?q=eng')->assertUnauthorized();
    }

    public function test_courses_page_add_edit_search_and_validation(): void
    {
        $this->actingAs($this->admin)->postJson('/api/courses', ['code' => ' cs 101 ', 'title' => ' Intro  to CS ', 'credits' => 3])
            ->assertCreated()->assertJsonPath('data.code', 'CS101')->assertJsonPath('data.title', 'Intro to CS')->assertJsonPath('data.source', 'manual');

        $this->actingAs($this->admin)->postJson('/api/courses', ['code' => 'cs101', 'title' => 'Other', 'credits' => 3])->assertUnprocessable()->assertJsonValidationErrors('code');
        $this->actingAs($this->admin)->postJson('/api/courses', ['code' => 'X1', 'title' => 'Zero', 'credits' => 0])->assertUnprocessable()->assertJsonValidationErrors('credits');
        $this->actingAs($this->admin)->postJson('/api/courses', ['code' => '', 'title' => 'No code', 'credits' => 3])->assertUnprocessable()->assertJsonValidationErrors('code');

        $id = Course::first()->id;
        $this->actingAs($this->admin)->putJson("/api/courses/{$id}", ['code' => 'CS101', 'title' => 'Introduction to CS', 'credits' => 4])->assertOk()->assertJsonPath('data.title', 'Introduction to CS');

        Course::create(['code' => 'AUTO1', 'title' => 'Auto', 'credits' => 3, 'source' => 'score_input']);
        $this->assertSame(['AUTO1'], $this->actingAs($this->admin)->getJson('/api/courses?auto_added=1')->json('data.*.code'));
        $this->assertSame(['CS101'], $this->actingAs($this->admin)->getJson('/api/courses?search=introduction')->json('data.*.code'));
        $this->assertSame(['CS101', 'AUTO1'], $this->actingAs($this->admin)->getJson('/api/courses?sort=-code')->json('data.*.code'));
    }

    public function test_courses_page_needs_the_academic_setup_permission(): void
    {
        $nobody = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($nobody)->getJson('/api/courses')->assertForbidden();
        $this->actingAs($nobody)->getJson('/api/courses/search?q=eng')->assertForbidden();
    }

    public function test_delete_is_blocked_when_scores_use_the_course(): void
    {
        $this->save([$this->row('ENG102', 'English II')])->assertCreated();
        $used = Course::where('code', 'ENG102')->first();
        $free = Course::create(['code' => 'FREE1', 'title' => 'Free', 'credits' => 3, 'source' => 'manual']);

        $this->actingAs($this->admin)->deleteJson("/api/courses/{$used->id}")->assertUnprocessable()->assertJsonPath('message', 'This course is used by 1 saved score and cannot be deleted.');
        $this->assertNotNull(Course::find($used->id));

        $this->actingAs($this->admin)->deleteJson("/api/courses/{$free->id}")->assertOk();
        $this->assertNull(Course::find($free->id));

        // The database refuses it too, even if the page check were skipped.
        $this->expectException(\Illuminate\Database\QueryException::class);
        $used->delete();
    }

    public function test_backfill_dry_run_then_real_run_is_idempotent(): void
    {
        $rec = \App\Models\CertificateRecord::create(['en_surname' => 'Sok']);
        $mk = fn ($code, $title, $credits) => CertificateSubjectResult::create(['certificate_record_id' => $rec->id, 'semester_no' => 1, 'code' => $code, 'title' => $title, 'credits' => $credits]);
        $mk('eng102', 'English 2', 3);
        $mk('ENG 102', 'English II', 3);   // latest: its title wins
        $mk('MTH101', 'Math 1', 3);
        $mk('MTH101', 'Math 1', 4);        // credits conflict
        $mk(null, 'No code', 3);

        $this->artisan('courses:backfill --dry-run')->expectsOutputToContain('Courses to create: 2')->expectsOutputToContain('MTH101')->assertSuccessful();
        $this->assertSame(0, Course::count());

        $this->artisan('courses:backfill')->assertSuccessful();
        $this->assertSame(2, Course::count());
        $eng = Course::where('code', 'ENG102')->first();
        $this->assertSame('English II', $eng->title);
        $this->assertSame('score_input', $eng->source);
        $this->assertNull($eng->created_by);
        $this->assertEquals(4, Course::where('code', 'MTH101')->value('credits'));
        $this->assertSame(4, CertificateSubjectResult::whereNotNull('course_id')->count());
        $this->assertSame('eng102', CertificateSubjectResult::orderBy('id')->first()->code); // text untouched

        $snapshot = [Course::orderBy('id')->get()->toArray(), CertificateSubjectResult::orderBy('id')->pluck('course_id')->all()];
        $this->artisan('courses:backfill')->expectsOutputToContain('Courses created: 0')->assertSuccessful();
        $this->assertSame($snapshot, [Course::orderBy('id')->get()->toArray(), CertificateSubjectResult::orderBy('id')->pluck('course_id')->all()]);
    }

    private function courseFile(string $csv): \Illuminate\Http\UploadedFile
    {
        $path = tempnam(sys_get_temp_dir(), 'crs').'.csv';
        file_put_contents($path, $csv);

        return new \Illuminate\Http\UploadedFile($path, 'courses.csv', 'text/csv', null, true);
    }

    public function test_import_adds_new_courses_and_skips_existing_codes(): void
    {
        Course::create(['code' => 'ENG102', 'title' => 'Original title', 'credits' => 3, 'source' => 'manual']);
        $csv = "Code,Course Title,Credits\n"
            ."eng 102,Changed title,4\n"     // exists (normalized): skipped, not updated
            ."MTH101,Mathematics 1,4\n"
            ."PHY101,Physics 1,\n"           // blank credits: default
            ."MTH101,Duplicate,3\n"          // twice in the file
            .",No code,3\n"
            ."BIO101,,3\n"
            ."CHM101,Chemistry,abc\n"
            ."CHM102,Chemistry 2,2.55\n";
        $this->actingAs($this->admin);

        $preview = $this->post('/api/courses/import', ['file' => $this->courseFile($csv), 'dry_run' => '1'], ['Accept' => 'application/json'])->assertOk()->json();
        $this->assertSame([8, 3, 1, 4], [$preview['total_rows'], $preview['created'], $preview['existing'], $preview['skipped']]);
        $this->assertSame(1, Course::count(), 'Dry run must not save.');

        $this->post('/api/courses/import', ['file' => $this->courseFile($csv)], ['Accept' => 'application/json'])->assertOk();
        $this->assertSame(4, Course::count());
        $this->assertSame('Original title', Course::where('code', 'ENG102')->value('title'));
        $this->assertEquals(3, Course::where('code', 'PHY101')->value('credits'));
        $this->assertEquals(2.6, Course::where('code', 'CHM102')->value('credits'));
        $math = Course::where('code', 'MTH101')->first();
        $this->assertSame(['manual', $this->admin->id], [$math->source, $math->created_by]);

        // Importing the same file again adds nothing.
        $again = $this->post('/api/courses/import', ['file' => $this->courseFile($csv)], ['Accept' => 'application/json'])->assertOk()->json();
        $this->assertSame([0, 4], [$again['created'], $again['existing']]);
    }

    public function test_import_rejects_a_file_without_headers_and_needs_permission(): void
    {
        $this->actingAs($this->admin)->post('/api/courses/import', ['file' => $this->courseFile("foo,bar\n1,2\n")], ['Accept' => 'application/json'])
            ->assertUnprocessable()->assertJsonPath('fatal', fn ($m) => str_contains($m, 'No header row'));

        $staff = User::where('email', 'staff@example.com')->firstOrFail();
        $this->actingAs($staff)->post('/api/courses/import', ['file' => $this->courseFile("Code,Title\nA1,B\n")], ['Accept' => 'application/json'])->assertForbidden();
        $this->assertSame(0, Course::count());
    }
}
