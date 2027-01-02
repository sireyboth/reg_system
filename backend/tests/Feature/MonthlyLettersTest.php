<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Campus;
use App\Models\Letter;
use App\Models\LookupOption;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use Carbon\Carbon;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\DB;
use OpenSpout\Reader\XLSX\Reader as XlsxReader;
use Tests\TestCase;

class MonthlyLettersTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    private Campus $tk;

    private Campus $smc;

    private int $number = 0;

    protected function setUp(): void
    {
        parent::setUp();
        $this->at('2026-03-20 10:00:00');
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $this->tk = Campus::create(['code' => 'TK', 'name_en' => 'Toul Kork']);
        $this->smc = Campus::create(['code' => 'SMC', 'name_en' => 'Samdech Campus']);
    }

    protected function tearDown(): void
    {
        Carbon::setTestNow();
        parent::tearDown();
    }

    /** Sets the clock to a Phnom Penh time. */
    private function at(string $time): void
    {
        Carbon::setTestNow(Carbon::parse($time, 'Asia/Phnom_Penh')->utc());
    }

    private function letter(array $attributes = []): Letter
    {
        return Letter::create([
            'year' => 2026, 'number' => ++$this->number, 'letter_type' => 'transcript', 'campus_id' => $this->tk->id,
            'status' => 'in_progress', 'recipient' => 'Sok Dara', 'issue_date' => now('Asia/Phnom_Penh')->toDateString(),
            ...$attributes,
        ]);
    }

    private function setStatus(Letter $letter, string $status): Letter
    {
        $this->actingAs($this->admin)->putJson("/api/letters/{$letter->id}/status", ['status' => $status])->assertOk();

        return $letter->refresh();
    }

    private function report(string $query = '', ?User $user = null): array
    {
        return $this->actingAs($user ?? $this->admin)->getJson("/api/reports/monthly-letters?{$query}")->assertOk()->json();
    }

    private function counts(array $row): array
    {
        return [$row['taken'], $row['done'], $row['in_progress'], $row['cancelled'], $row['reissued']];
    }

    private function migration(): object
    {
        return require database_path('migrations/2027_01_19_090000_add_done_at_to_letters.php');
    }

    public function test_months_follow_phnom_penh_time(): void
    {
        // 00:30 on 1 March in Phnom Penh is still 28 February in UTC.
        $this->at('2026-03-01 00:30:00');
        $this->letter();
        $this->at('2026-03-20 10:00:00');

        $this->assertSame(1, $this->report('month=2026-03')['totals']['taken']);
        $this->assertSame(0, $this->report('month=2026-02')['totals']['taken']);
    }

    public function test_a_letter_taken_in_one_month_and_done_in_the_next(): void
    {
        $this->at('2026-02-10 09:00:00');
        $letter = $this->letter();
        $this->at('2026-03-05 09:00:00');
        $this->setStatus($letter, 'done');

        $february = $this->report('month=2026-02');
        $this->assertSame([1, 0, 1, 0, 0], $this->counts($february['totals']));
        $march = $this->report('month=2026-03');
        $this->assertSame([0, 1, 0, 0, 0], $this->counts($march['totals']));
        $this->assertSame(['January', 'February', 'March'], array_column($march['by_month'], 'label'));
        $this->assertSame([0, 1, 0], array_column($march['by_month'], 'taken'));
        $this->assertSame([0, 0, 1], array_column($march['by_month'], 'done'));
    }

    public function test_done_at_follows_the_status(): void
    {
        $letter = $this->letter();
        $this->assertNull($letter->done_at);

        $first = $this->setStatus($letter, 'done')->done_at;
        $this->assertNotNull($first);
        $this->at('2026-03-21 10:00:00');
        $this->assertEquals($first, $this->setStatus($letter, 'done')->done_at);

        // Reissue pending, a rejected reissue (back to Done) and Replaced keep the date.
        foreach (['reissue_pending', 'done', 'replaced'] as $status) {
            $letter->update(['status' => $status]);
            $this->assertEquals($first, $letter->refresh()->done_at, $status);
        }

        $reopened = $this->letter();
        $this->setStatus($reopened, 'done');
        $this->assertNull($this->setStatus($reopened, 'in_progress')->done_at);

        // An old letter with no known date does not get one from a rejected reissue.
        $old = $this->letter(['status' => 'reissue_pending']);
        $old->update(['status' => 'done']);
        $this->assertNull($old->refresh()->done_at);

        // done_at is not listed as its own change in the history.
        $this->assertFalse(ActivityLog::where('record_type', 'Letter')->get()->contains(fn ($l) => array_key_exists('done_at', $l->properties['new'] ?? [])));
    }

    public function test_an_imported_done_letter_is_finished_on_its_issue_date(): void
    {
        $csv = implode("\n", [
            'Number,Name,Letter,Issue date,Action',
            '0101/26,Dated,Transcript,2026-01-05,Done',
            '0102/26,Undated,Transcript,,Done',
            '0103/26,Waiting,Transcript,2026-01-06,Inprogress',
            '0104/26,Undated waiting,Transcript,,Inprogress',
        ]);
        $this->actingAs($this->admin)->post('/api/letters/import', ['file' => UploadedFile::fake()->createWithContent('letters.csv', $csv)], ['Accept' => 'application/json'])->assertOk();

        $done = Letter::where('number', 101)->firstOrFail();
        $this->assertSame('2026-01-05', $done->done_at->timezone('Asia/Phnom_Penh')->toDateString());
        $this->assertNull(Letter::where('number', 102)->firstOrFail()->done_at);
        $this->assertNull(Letter::where('number', 103)->firstOrFail()->done_at);

        // The two without a date got today as created_at: they are reported apart and counted nowhere.
        $march = $this->report('month=2026-03');
        $this->assertSame(2, $march['undated']);
        $this->assertSame([0, 0, 1, 0, 0], $this->counts($march['totals']));
        $this->assertSame([2, 1, 1, 0, 0], $this->counts($this->report('month=2026-01')['totals']));
    }

    public function test_the_backfill_uses_the_log_then_the_issue_date_and_never_today(): void
    {
        $this->at('2026-02-03 09:00:00');
        $logged = $this->letter();
        $this->setStatus($logged, 'done');
        $this->setStatus($logged, 'in_progress');
        $this->at('2026-02-09 09:00:00');
        $this->setStatus($logged, 'done'); // the latest one counts
        $dated = $this->letter(['status' => 'replaced', 'issue_date' => '2026-01-15']);
        $unknown = $this->letter(['status' => 'done', 'issue_date' => null]);
        $open = $this->letter();
        $this->at('2026-03-20 10:00:00');
        DB::table('letters')->update(['done_at' => null]);
        $before = DB::table('letters')->orderBy('id')->pluck('updated_at')->all();
        $logs = ActivityLog::count();

        $counts = $this->migration()->backfill();

        $this->assertSame(['from_log' => 1, 'from_issue_date' => 1, 'no_date' => 1], $counts);
        $this->assertSame('2026-02-09 02:00:00', $logged->refresh()->done_at->format('Y-m-d H:i:s'));
        $this->assertSame('2026-01-15 05:00:00', $dated->refresh()->done_at->format('Y-m-d H:i:s'));
        $this->assertNull($unknown->refresh()->done_at);
        $this->assertNull($open->refresh()->done_at);
        $this->assertSame($before, DB::table('letters')->orderBy('id')->pluck('updated_at')->all());
        $this->assertSame($logs, ActivityLog::count());
    }

    public function test_cancelled_reissued_and_types_and_campuses(): void
    {
        LookupOption::create(['type' => 'letter_type', 'code' => 'retired', 'name_en' => 'Retired type', 'is_active' => false]);
        LookupOption::create(['type' => 'letter_type', 'code' => 'unused', 'name_en' => 'Unused type', 'is_active' => false]);

        $cancelled = $this->letter(['letter_type' => 'retired']);
        $this->setStatus($cancelled, 'done');
        $this->actingAs($this->admin)->postJson("/api/letters/{$cancelled->id}/cancel", ['reason' => 'Wrong'])->assertOk();
        $old = $this->letter(['status' => 'replaced']);
        $this->letter(['replaces_letter_id' => $old->id, 'letter_type' => 'copy', 'copy_of_type' => 'transcript', 'campus_id' => $this->smc->id]);
        $this->letter(['letter_type' => null, 'campus_id' => null]);

        $report = $this->report();
        $this->assertSame('2026-03', $report['month']);
        // A cancelled letter is not Done, even though it was.
        $this->assertSame([4, 0, 2, 1, 1], $this->counts($report['totals']));
        $types = collect($report['by_type']['rows'])->keyBy('label');
        $this->assertSame([1, 0, 0, 1, 0], $this->counts($types['Retired type']));
        $this->assertSame([1, 0, 1, 0, 1], $this->counts($types['Copy of Transcript']));
        $this->assertSame([1, 0, 1, 0, 0], $this->counts($types['No type']));
        $this->assertSame([0, 0, 0, 0, 0], $this->counts($types['Status Certification']));
        $this->assertArrayNotHasKey('Unused type', $types->all());
        $campuses = collect($report['by_campus']['rows'])->keyBy('label');
        $this->assertSame([1, 0, 1, 0, 0], $this->counts($campuses['No campus']));
        $this->assertSame($report['totals'], $report['by_type']['total']);
        $this->assertSame($report['totals'], $report['by_campus']['total']);

        $smc = $this->report("campus_id={$this->smc->id}");
        $this->assertSame(1, $smc['totals']['taken']);
        $this->assertSame(['Samdech Campus'], array_column($smc['by_campus']['rows'], 'label'));
    }

    public function test_copies_are_documents_each_in_its_own_row_and_counted_once(): void
    {
        LookupOption::create(['type' => 'letter_type', 'code' => 'retired', 'name_en' => 'Retired type', 'is_active' => false]);
        $copy = fn (?string $of) => $this->letter(['letter_type' => 'copy', 'copy_of_type' => $of]);
        $this->letter();
        $copy('transcript');
        $this->setStatus($copy('transcript'), 'done');
        $copy('foundation');
        $copy('retired'); // no original of this inactive type: only the copy row shows
        $copy(null);

        $report = $this->report();
        $labels = array_column($report['by_type']['rows'], 'label');
        $rows = collect($report['by_type']['rows'])->keyBy('label');

        $this->assertSame([6, 1, 5, 0, 0], $this->counts($report['totals']));
        $this->assertSame($report['totals'], $report['by_type']['total']);
        $this->assertSame($report['totals'], $report['by_campus']['total']);
        $this->assertSame(6, $report['by_month'][2]['taken']);
        $this->assertSame(6, $rows->sum('taken'));
        $this->assertSame(1, $rows->sum('done'));

        $this->assertSame([1, 0, 1, 0, 0], $this->counts($rows['Transcript']));
        $this->assertSame([2, 1, 1, 0, 0], $this->counts($rows['Copy of Transcript']));
        $this->assertSame(0, $rows['Foundation']['taken']);
        $this->assertSame(1, $rows['Copy of Foundation']['taken']);
        $this->assertSame(1, $rows['Copy of Retired type']['taken']);
        $this->assertSame(1, $rows['Copy (document not recorded)']['taken']);

        // Directly under the original; no single "Copy" row, and no copy row without letters.
        foreach (['Transcript', 'Foundation'] as $name) {
            $this->assertSame("Copy of {$name}", $labels[array_search($name, $labels, true) + 1]);
        }
        $this->assertNotContains('Copy', $labels);
        $this->assertNotContains('Retired type', $labels);
        $this->assertNotContains('Copy of Status Certification', $labels);
    }

    public function test_a_campus_user_and_permissions(): void
    {
        $this->letter();
        $this->letter(['campus_id' => $this->smc->id]);
        $this->letter(['campus_id' => null]);

        $role = Role::create(['name' => 'Reports', 'slug' => 'reports']);
        $role->permissions()->sync(Permission::where('key', 'monthly-report.view')->pluck('id'));
        $user = $this->user('reports@example.com');
        $user->roles()->sync([$role->id]);
        $user->campuses()->sync([$this->tk->id]);

        $report = $this->report('', $user);
        $this->assertSame(1, $report['totals']['taken']);
        $this->assertSame(['Toul Kork'], array_column($report['campuses'], 'label'));
        $this->assertSame(['Toul Kork'], array_column($report['by_campus']['rows'], 'label'));
        $this->assertSame(0, $this->report("campus_id={$this->smc->id}", $user)['totals']['taken']);
        $this->actingAs($user)->get('/api/reports/monthly-letters/export', ['Accept' => 'application/json'])->assertForbidden();

        $this->actingAs($this->user('nobody@example.com'))->getJson('/api/reports/monthly-letters')->assertForbidden();
    }

    private function user(string $email): User
    {
        return User::create(['name' => 'Staff', 'email' => $email, 'password' => 'Secret@12345', 'is_active' => true]);
    }

    public function test_the_export_has_the_same_figures_as_the_page(): void
    {
        $this->setStatus($this->letter(), 'done');
        $this->letter(['campus_id' => $this->smc->id]);
        $report = $this->report('month=2026-03');

        $content = $this->actingAs($this->admin)->get('/api/reports/monthly-letters/export?month=2026-03')->assertOk()->streamedContent();
        $path = tempnam(sys_get_temp_dir(), 'test').'.xlsx';
        file_put_contents($path, $content);
        $reader = new XlsxReader;
        $reader->open($path);
        $rows = [];
        foreach ($reader->getSheetIterator() as $sheet) {
            foreach ($sheet->getRowIterator() as $row) {
                $rows[] = array_map(fn ($cell) => $cell->getValue(), $row->getCells());
            }
        }
        $reader->close();
        unlink($path);

        $this->assertSame('Certificate Letters — March 2026', $rows[0][0]);
        $this->assertSame('Campus: All campuses', $rows[1][0]);
        $this->assertContains('Documents', array_merge(...$rows));
        $totals = array_values(array_filter($rows, fn ($r) => ($r[0] ?? null) === 'Total'));
        $this->assertCount(2, $totals);
        foreach ($totals as $total) {
            $this->assertEquals($this->counts($report['totals']), array_slice($total, 1, 5));
        }
        $march = array_values(array_filter($rows, fn ($r) => ($r[0] ?? null) === 'March'))[0];
        $this->assertEquals([2, 1, 0], array_slice($march, 1, 3));
    }
}
