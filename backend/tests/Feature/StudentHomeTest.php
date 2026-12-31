<?php

namespace Tests\Feature;

use App\Models\ActivityLog;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\HomeNotice;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Shift;
use App\Models\Student;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** /home: the notices, office hours and absence rules students see, and the staff screen that writes them. */
class StudentHomeTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->travelTo('2026-12-30 18:00:00'); // 31 December 01:00 in Phnom Penh
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
    }

    private function notice(array $more = []): array
    {
        return ['title_km' => 'ឈប់សម្រាក', 'title_en' => 'Holiday', 'body_km' => 'ការិយាល័យបិទ។', 'body_en' => 'The office is closed.', 'starts_on' => '2026-12-31', 'ends_on' => '2027-01-02', ...$more];
    }

    private function userWith(array $permissions): User
    {
        $role = Role::create(['name' => 'Test role', 'slug' => 'test-role']);
        $role->permissions()->sync(Permission::whereIn('key', $permissions)->pluck('id'));
        $user = User::factory()->create()->refresh();
        $user->roles()->sync([$role->id]);

        return $user;
    }

    public function test_students_see_only_todays_notices_by_the_phnom_penh_day(): void
    {
        HomeNotice::create($this->notice(['title_en' => 'Starts today']));
        HomeNotice::create($this->notice(['title_en' => 'Last day today', 'starts_on' => '2026-12-01', 'ends_on' => '2026-12-31']));
        HomeNotice::create($this->notice(['title_en' => 'Ended', 'starts_on' => '2026-12-01', 'ends_on' => '2026-12-30']));
        HomeNotice::create($this->notice(['title_en' => 'Tomorrow', 'starts_on' => '2027-01-01']));

        $this->getJson('/api/public/student-home')->assertOk()
            ->assertJsonPath('data.notices.*.title_en', ['Starts today', 'Last day today']);
    }

    public function test_the_public_answer_has_no_staff_name_and_at_most_three_notices(): void
    {
        foreach (range(1, 5) as $i) {
            HomeNotice::create($this->notice(['created_by' => $this->admin->id]));
        }

        $data = $this->getJson('/api/public/student-home')->assertOk()->assertJsonCount(3, 'data.notices')->json('data');
        $this->assertSame(['id', 'title_km', 'body_km', 'title_en', 'body_en', 'date'], array_keys($data['notices'][0]));
        $this->assertSame([6, 10, 13, 16], array_column($data['absence_rules'], 'from'));
        $this->assertNull($data['office']);
    }

    public function test_khmer_is_used_when_a_notice_has_no_english(): void
    {
        $this->actingAs($this->admin)->postJson('/api/home-notices', $this->notice(['title_en' => '', 'body_en' => '']))->assertCreated()->assertJsonPath('data.state', 'showing');

        $this->getJson('/api/public/student-home')->assertJsonPath('data.notices.0.title_en', 'ឈប់សម្រាក')->assertJsonPath('data.notices.0.body_en', 'ការិយាល័យបិទ។');
    }

    public function test_the_office_writes_changes_and_deletes_a_notice(): void
    {
        $this->actingAs($this->admin);
        $id = $this->postJson('/api/home-notices', $this->notice())->assertCreated()->json('data.id');
        $this->putJson("/api/home-notices/{$id}", $this->notice(['ends_on' => '2026-12-31', 'title_en' => 'Changed']))->assertOk()->assertJsonPath('data.title_en', 'Changed');
        $this->getJson('/api/home-notices?state=showing')->assertOk()->assertJsonPath('meta.total', 1)->assertJsonPath('data.0.created_by', $this->admin->name);
        $this->getJson('/api/home-notices?state=ended')->assertJsonPath('meta.total', 0);
        $this->get('/api/home-notices/export')->assertOk()->assertDownload();
        $this->deleteJson("/api/home-notices/{$id}")->assertOk();
        $this->assertDatabaseCount('home_notices', 0);
        $this->assertSame(['created', 'updated', 'deleted'], ActivityLog::where('record_type', 'HomeNotice')->orderBy('id')->pluck('event')->all());
    }

    public function test_a_notice_needs_khmer_text_and_a_last_day_after_the_first(): void
    {
        $this->actingAs($this->admin);
        $this->postJson('/api/home-notices', $this->notice(['title_km' => '', 'body_km' => '', 'ends_on' => '2026-12-30']))->assertStatus(422)->assertJsonValidationErrors(['title_km', 'body_km', 'ends_on']);
        $this->postJson('/api/home-notices', $this->notice(['ends_on' => null]))->assertStatus(422)->assertJsonValidationErrors('ends_on');
    }

    public function test_office_hours_and_places_show_only_when_filled_in(): void
    {
        $tk = Campus::create(['code' => 'T-TK', 'name_en' => 'Test TK', 'name_kh' => 'សាខា']);
        $empty = Campus::create(['code' => 'T-E', 'name_en' => 'Empty']);
        $closed = Campus::create(['code' => 'T-C', 'name_en' => 'Not active', 'is_active' => false]);
        $this->actingAs($this->admin)->putJson('/api/office-info', [
            'weekday_hours' => '7:30 - 17:00', 'weekend_hours' => '8:00', 'weekend_closed' => true,
            'places' => [
                ['campus_id' => $tk->id, 'place_km' => 'អគារ A', 'place_en' => ''],
                ['campus_id' => $empty->id, 'place_km' => '', 'place_en' => ''],
                ['campus_id' => $closed->id, 'place_km' => 'B', 'place_en' => 'B'],
            ],
        ])->assertOk()->assertJsonCount(2, 'data.places');

        $this->getJson('/api/public/student-home')->assertJsonPath('data.office', [
            'weekday_hours' => '7:30 - 17:00', 'weekend_hours' => null, 'weekend_closed' => true,
            'places' => [['campus_en' => 'Test TK', 'campus_km' => 'សាខា', 'place_en' => 'អគារ A', 'place_km' => 'អគារ A']],
        ]);
        $this->assertDatabaseHas('activity_logs', ['record_type' => 'OfficeInfo', 'event' => 'updated']);
    }

    private function student(Campus $campus): Student
    {
        return Student::create([
            'student_code' => '0022909', 'name_en' => 'Sok Dara', 'name_kh' => 'សុខ ដារ៉ា', 'gender' => 'M', 'date_of_birth' => '2005-04-12',
            'batch_id' => Batch::create(['code' => 'B23', 'name_en' => 'Batch 23'])->id,
            'major_id' => Major::create(['name_en' => 'Accounting', 'faculty_id' => Faculty::create(['name_en' => 'Business'])->id])->id,
            'degree_type_id' => DegreeType::where('code', 'BACH')->value('id'), 'shift_id' => Shift::where('code', 'MOR')->value('id'),
            'intake_id' => Intake::create(['code' => 'OCT26', 'name_en' => 'October 2026'])->id, 'campus_id' => $campus->id, 'status' => 'new', 'registered_at' => '2026-10-01',
        ]);
    }

    public function test_opening_home_gives_only_the_campus_and_never_counts_as_an_id_card_sign_in(): void
    {
        $student = $this->student(Campus::create(['code' => 'SMC', 'name_en' => 'Steung Mean Chey']));
        $signIn = ['student_code' => '22909', 'password' => config('students.portal_password')];

        foreach (range(1, 5) as $i) {
            $this->postJson('/api/public/id-photo/check', $signIn)->assertOk()->assertExactJson(['data' => ['campus' => 'SMC']]);
        }
        $this->assertSame(0, (int) $student->refresh()->portal_sign_ins);

        // The card keeps its own limit, and /home still opens once that is used up.
        foreach (range(1, 3) as $i) {
            $this->postJson('/api/public/id-photo/login', $signIn)->assertOk();
        }
        $this->postJson('/api/public/id-photo/login', $signIn)->assertStatus(422);
        $this->postJson('/api/public/id-photo/check', $signIn)->assertOk();
        $this->assertSame(3, (int) $student->refresh()->portal_sign_ins);
    }

    public function test_opening_home_needs_a_known_id_and_the_right_password(): void
    {
        $this->student(Campus::create(['code' => 'SMC', 'name_en' => 'Steung Mean Chey']));
        $this->postJson('/api/public/id-photo/check', ['student_code' => '0022909', 'password' => 'wrong'])->assertStatus(422)->assertJsonMissingPath('data');
        $this->postJson('/api/public/id-photo/check', ['student_code' => '0099999', 'password' => config('students.portal_password')])->assertStatus(422);
    }

    public function test_the_staff_screen_needs_a_sign_in(): void
    {
        $this->getJson('/api/home-notices')->assertUnauthorized();
        $this->putJson('/api/office-info')->assertUnauthorized();
    }

    public function test_each_action_needs_its_permission(): void
    {
        $notice = HomeNotice::create($this->notice());
        $this->actingAs($this->userWith(['student-home.view']));
        $this->getJson('/api/home-notices')->assertOk();
        $this->getJson('/api/office-info')->assertOk();
        $this->postJson('/api/home-notices', $this->notice())->assertForbidden();
        $this->putJson("/api/home-notices/{$notice->id}", $this->notice())->assertForbidden();
        $this->deleteJson("/api/home-notices/{$notice->id}")->assertForbidden();
        $this->getJson('/api/home-notices/export')->assertForbidden();
        $this->putJson('/api/office-info', ['weekend_closed' => false, 'places' => []])->assertForbidden();
    }
}
