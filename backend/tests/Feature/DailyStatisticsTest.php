<?php

namespace Tests\Feature;

use App\Models\Attendance\TelegramContact;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Student;
use App\Models\User;
use App\Services\Reports\DailyStatisticsSender;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Http;
use Tests\TestCase;

class DailyStatisticsTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private Batch $batch;

    private Batch $older;

    private Campus $main;

    private Campus $second;

    protected function setUp(): void
    {
        parent::setUp();
        Carbon::setTestNow('2027-01-15 05:00:00'); // noon in Phnom Penh
        $this->older = Batch::create(['code' => 'B23', 'name_en' => 'B23']);
        $this->batch = Batch::create(['code' => 'B24', 'name_en' => 'B24']);
        $this->main = Campus::create(['code' => 'MAIN', 'name_en' => 'Main']);
        $this->second = Campus::create(['code' => 'TWO', 'name_en' => 'Two']);
    }

    private function student(string $status, string $registered, ?Campus $campus = null, ?Batch $batch = null): Student
    {
        $student = Student::factory()->create([
            'campus_id' => ($campus ?? $this->main)->id, 'batch_id' => ($batch ?? $this->batch)->id,
            'degree_type_id' => DegreeType::firstOrCreate(['code' => 'BACH'], ['name_en' => 'Bachelor'])->id,
            'registered_at' => $registered,
        ]);
        $student->termRecords()->create(['year_level' => 1, 'semester' => 1, 'status' => $status, 'registered_at' => $registered]);

        return $student;
    }

    private function admin(): User
    {
        return User::where('email', 'admin@example.com')->firstOrFail();
    }

    public function test_todays_report_lists_who_and_counts_them_by_batch(): void
    {
        $this->student('active', '2027-01-15');
        $this->student('active', '2027-01-15');
        $this->student('active', '2027-01-02');
        $this->student('unpaid', '2027-01-15'); // studying, but not a new paid registration
        $this->student('active', '2027-01-15', $this->second, $this->older);

        $day = $this->actingAs($this->admin())->getJson('/api/reports/daily-statistics/day')->assertOk()->json();

        $this->assertSame(['new' => 3, 'in' => 0, 'out' => 0], $day['total']['today']);
        $this->assertSame(4, $day['total']['month']['new']);
        $this->assertSame(['B24', 'B23'], array_column($day['by_batch'], 'label'));
        $this->assertSame(2, $day['by_batch'][0]['today']['new']);
        $this->assertSame(4, $day['by_batch'][0]['studying']);
        $this->assertCount(3, $day['students']);
        $this->assertSame(1, $day['students'][0]['year']);
        $this->assertSame(1, $this->getJson('/api/reports/daily-statistics/day?date=2027-01-02')->assertOk()->json('total.today.new'));
        $this->assertSame(1, $this->getJson("/api/reports/daily-statistics/day?campus_id={$this->second->id}")->json('total.today.new'));
        $this->get('/api/reports/daily-statistics/day/export')->assertOk()->assertDownload('daily-report-2027-01-15.xlsx');
        $this->actingAs(User::factory()->create(['is_active' => true]))->getJson('/api/reports/daily-statistics/day')->assertForbidden();
    }

    public function test_the_board_counts_paid_year_one_students_against_the_plan(): void
    {
        $this->student('active', '2027-01-15');
        $this->student('active', '2027-01-02');
        $this->student('unpaid', '2027-01-15');
        $this->student('dropout', '2027-01-03');
        $this->student('active', '2026-01-03', $this->second, $this->older);

        $this->actingAs($this->admin())->putJson('/api/reports/year-one', [
            'batch_id' => $this->batch->id, 'targets' => [$this->main->id => 8], 'previous' => [$this->older->id => [$this->main->id => 50]],
            'dates' => [['label' => 'Phnom Penh', 'first' => '2026-10-26', 'second' => null]],
        ])->assertNoContent();

        $board = $this->actingAs($this->admin())->getJson('/api/reports/year-one')->assertOk()->json();
        $main = $this->main->id;

        $this->assertSame('B24', $board['batch_label']);
        $this->assertSame(1, $board['paid_today']['values'][$main]);
        $this->assertSame(2, $board['total']['values'][$main]);
        $this->assertEquals(25, $board['percent']['values'][$main]);
        $this->assertSame(50, $board['previous'][0]['values'][$main], 'the typed figure wins');
        $this->assertSame(1, $board['previous'][0]['values'][$this->second->id], 'counted from the records');
    }

    public function test_the_board_starts_with_the_registrars_own_figures(): void
    {
        $campus = Campus::create(['code' => 'SMC', 'name_en' => 'Steung Mean Chey']);
        $this->student('active', '2027-01-15', $campus)->update(['gender' => 'F']);

        $board = $this->actingAs($this->admin())->getJson('/api/reports/year-one')->assertOk()->json();

        $this->assertSame([2026, 2025], [$board['total']['year'], $board['previous'][0]['year']]);
        $this->assertSame(1004, $board['previous'][0]['values'][$campus->id]);
        $this->assertSame(1184, $board['target']['values'][$campus->id]);
        $this->assertSame(1, $board['female_today']['values'][$campus->id]);
        $this->assertSame('26-10', substr($board['dates'][0]['first'], 8).'-'.substr($board['dates'][0]['first'], 5, 2));

        // The day's new students by campus, shift and major.
        $this->assertSame([1, 1], [$board['days'][0]['registered'][0]['total'], $board['days'][0]['registered'][0]['female']]);

        // An intake typed by the office wins over the count.
        $this->putJson('/api/reports/year-one', [
            'batch_id' => $this->batch->id, 'targets' => [], 'previous' => [], 'dates' => [], 'intakes' => ['Intake 2' => [$campus->id => 12]],
        ])->assertNoContent();
        $intakes = collect($this->getJson('/api/reports/year-one')->json('intakes'))->keyBy('label');
        $this->assertSame(12, $intakes['Intake 2']['values'][$campus->id]);
        $this->assertSame([$campus->id], $intakes['Intake 2']['typed']);
        // The total follows: the one student counted (no intake) and the 12 typed.
        $this->assertSame(13, $this->getJson('/api/reports/year-one')->json('total.values.'.$campus->id));

        $this->putJson('/api/reports/year-one', [
            'batch_id' => $this->batch->id, 'targets' => [], 'previous' => [], 'dates' => [], 'names' => [$campus->id => 'New name'],
        ])->assertNoContent();
        $this->assertSame('New name', collect($this->getJson('/api/reports/year-one')->json('campuses'))->firstWhere('id', $campus->id)['label']);
    }

    public function test_a_closed_season_keeps_its_figures_and_is_what_next_year_is_compared_with(): void
    {
        $this->student('active', '2027-01-15');
        $this->student('active', '2027-01-02');
        $this->actingAs($this->admin())->postJson('/api/reports/year-one/close', ['batch_id' => $this->batch->id])->assertNoContent();

        // Registration goes on: the daily report counts it, the closed board does not.
        $this->student('active', '2027-01-15');
        Carbon::setTestNow('2027-01-20 05:00:00');
        $this->student('active', '2027-01-20');

        $board = $this->getJson("/api/reports/year-one?batch_id={$this->batch->id}")->assertOk()->json();
        $this->assertSame(['closed', '2027-01-15', 2], [$board['source'], $board['date'], $board['total']['total']]);
        $this->assertSame('2027-01-15', $board['closed']['date']);
        $this->assertSame([2, 1], [$board['days'][0]['total'], $board['days'][0]['registered'][0]['total']]);
        $this->assertSame(1, $this->getJson('/api/reports/daily-statistics/day')->json('total.today.new'));
        $this->putJson('/api/reports/year-one', ['batch_id' => $this->batch->id, 'targets' => [], 'previous' => [], 'dates' => []])->assertStatus(422);

        $next = Batch::create(['code' => 'B25', 'name_en' => 'B25']);
        $row = $this->getJson("/api/reports/year-one?batch_id={$next->id}")->json('previous.0');
        $this->assertSame(['B24', 2], [$row['label'], $row['total']]);

        $this->postJson('/api/reports/year-one/reopen', ['batch_id' => $this->batch->id])->assertNoContent();
        $board = $this->getJson("/api/reports/year-one?batch_id={$this->batch->id}")->json();
        $this->assertSame(['live', null, 4], [$board['source'], $board['closed'], $board['total']['total']]);
    }

    public function test_each_day_is_kept_as_it_was_and_unsaved_days_are_counted_from_date_register(): void
    {
        $this->student('active', '2027-01-10');
        $late = $this->student('active', '2027-01-15');
        $main = $this->main->id;
        $this->artisan('reports:year-one-record')->assertSuccessful();

        // The next day the saved figure stays, even though the student has since dropped out.
        Carbon::setTestNow('2027-01-16 05:00:00');
        $late->termRecords()->first()->setRelation('student', $late)->update(['status' => 'dropout']);
        $board = $this->actingAs($this->admin())->getJson('/api/reports/year-one?date=2027-01-15')->assertOk()->json();

        $this->assertSame(['saved', 2, 1], [$board['source'], $board['total']['values'][$main], $board['paid_today']['values'][$main]]);
        $days = collect($board['days'])->keyBy('date');
        $this->assertSame(['saved', 2, 1], [$days['2027-01-15']['source'], $days['2027-01-15']['total'], $days['2027-01-15']['total_change']]);
        $this->assertSame(['calculated', 1, 1], [$days['2027-01-10']['source'], $days['2027-01-10']['total'], $days['2027-01-10']['total_change']]);
        $this->assertSame(['live', 1, -1], [$days['2027-01-16']['source'], $days['2027-01-16']['total'], $days['2027-01-16']['total_change']]);
    }

    public function test_the_daily_record_dates_each_event_and_follows_the_batch_filter(): void
    {
        $this->student('active', '2027-01-15');
        $this->student('unpaid', '2027-01-15');
        $this->student('transferred', '2027-01-04');
        $this->student('re_enrolled', '2027-01-05', $this->second, $this->older);
        // Registered last month, dropped out today: dated by the day the change was saved.
        $dropped = $this->student('active', '2026-12-01');
        $dropped->termRecords()->first()->setRelation('student', $dropped)->update(['status' => 'dropout']);
        // Wrong status corrected the same day: not counted.
        $mistake = $this->student('active', '2026-12-01');
        $record = $mistake->termRecords()->first()->setRelation('student', $mistake);
        $record->update(['status' => 'deferred']);
        $record->update(['status' => 'active']);

        $report = $this->actingAs($this->admin())->getJson('/api/reports/daily-statistics')->assertOk()->json();
        $days = collect($report['days'])->keyBy('date');

        $this->assertCount(15, $days);
        $this->assertSame([1, 1], [$days['2027-01-15']['new'], $days['2027-01-15']['dropout']]);
        $this->assertSame(1, $days['2027-01-04']['transferred']);
        $this->assertSame(1, $days['2027-01-05']['re_enrolled']);
        $this->assertSame([2, 1, 0], [$report['total']['total_in'], $report['total']['total_out'], $report['total']['deferred']]);

        $older = $this->actingAs($this->admin())->getJson('/api/reports/daily-statistics?batch_id='.$this->older->id)->json();
        $this->assertSame([1, 0], [$older['total']['total_in'], $older['total']['total_out']]);
    }

    public function test_the_big_cards_show_every_campus_in_use_and_the_tables_only_the_busy_ones(): void
    {
        $this->student('active', '2027-01-15');
        $this->student('active', '2026-05-01', $this->second);

        $daily = $this->actingAs($this->admin())->getJson('/api/reports/daily-statistics')->assertOk()->json();

        $this->assertSame([$this->main->id], array_column($daily['campuses'], 'id'));
        $this->assertSame([$this->main->id, $this->second->id], array_column($daily['campus_cards'], 'id'));
    }

    public function test_the_evening_send_goes_once_and_only_when_switched_on(): void
    {
        config(['services.telegram.bot_token' => 'test-token']);
        Http::fake(['*' => Http::response(['ok' => true])]);
        $this->student('active', '2027-01-15');
        TelegramContact::create(['chat_id' => 42, 'phone' => '077000000']);
        $sender = new DailyStatisticsSender;

        $this->assertSame('off', $sender->sendDaily());
        $this->actingAs($this->admin())->putJson('/api/reports/daily-statistics/telegram', ['to' => '077 000 000', 'enabled' => true])
            ->assertOk()->assertJson(['ready' => true]);

        $this->assertSame('sent', $sender->sendDaily());
        $this->assertSame('already', $sender->sendDaily());
        Http::assertSentCount(1);
        Http::assertSent(fn ($request) => $request['chat_id'] === 42 && str_contains($request['text'], 'Daily student statistics'));
    }

    public function test_a_campus_user_cannot_close_the_season(): void
    {
        $user = $this->admin();
        $user->campuses()->sync([$this->main->id]);
        $this->actingAs($user->fresh())->postJson('/api/reports/year-one/close', ['batch_id' => $this->batch->id])->assertForbidden();
    }

    public function test_a_campus_user_cannot_change_another_campus_or_the_telegram_send(): void
    {
        $user = $this->admin();
        $user->campuses()->sync([$this->main->id]);

        $this->actingAs($user)->putJson('/api/reports/year-one', [
            'batch_id' => $this->batch->id, 'targets' => [$this->second->id => 8], 'previous' => [], 'dates' => [],
        ])->assertForbidden();
        $this->actingAs($user)->getJson('/api/reports/daily-statistics/telegram')->assertForbidden();
        $this->actingAs($user)->getJson('/api/reports/daily-statistics?campus_id='.$this->second->id)->assertForbidden();
    }
}
