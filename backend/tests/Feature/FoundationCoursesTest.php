<?php

namespace Tests\Feature;

use App\Models\Batch;
use App\Models\Course;
use App\Models\Faculty;
use App\Models\Major;
use App\Models\User;
use Illuminate\Foundation\Testing\RefreshDatabase;
use Tests\TestCase;

/** Academic Setup > Foundation courses, and the Khmer title of a course. */
class FoundationCoursesTest extends TestCase
{
    use RefreshDatabase;

    protected bool $seed = true;

    private User $admin;

    protected function setUp(): void
    {
        parent::setUp();
        $this->admin = User::where('email', 'admin@example.com')->firstOrFail();
        $faculty = Faculty::create(['name_en' => 'Science'])->id;
        Major::create(['name_en' => 'Computer Science', 'faculty_id' => $faculty]);
        Major::create(['name_en' => 'Mathematics', 'faculty_id' => $faculty]);
        Batch::create(['name_en' => 'B23']);
        Batch::create(['name_en' => 'B24']);
    }

    private function course(string $code): Course
    {
        return Course::create(['code' => $code, 'title' => "Title {$code}", 'credits' => 3, 'source' => Course::SOURCE_MANUAL]);
    }

    public function test_course_keeps_a_khmer_title(): void
    {
        $id = $this->actingAs($this->admin)->postJson('/api/courses', ['code' => 'khm101', 'title' => 'Khmer Studies', 'title_kh' => ' ខ្មែរសិក្សា ', 'credits' => 3])
            ->assertCreated()->assertJsonPath('data.title_kh', 'ខ្មែរសិក្សា')->json('data.id');

        // Not sent: kept. Sent blank: cleared.
        $this->putJson("/api/courses/{$id}", ['code' => 'KHM101', 'title' => 'Khmer Studies', 'credits' => 3])->assertJsonPath('data.title_kh', 'ខ្មែរសិក្សា');
        $this->putJson("/api/courses/{$id}", ['code' => 'KHM101', 'title' => 'Khmer Studies', 'title_kh' => '', 'credits' => 3])->assertJsonPath('data.title_kh', null);
    }

    public function test_each_batch_and_major_saves_its_own_ordered_list(): void
    {
        [$first, $second] = Major::query()->orderBy('id')->take(2)->pluck('id')->all();
        [$batch, $nextBatch] = Batch::query()->orderBy('id')->take(2)->pluck('id')->all();
        $a = $this->course('AAA101');
        $b = $this->course('BBB101');

        $this->actingAs($this->admin)->putJson('/api/foundation-courses', ['batch_id' => $batch, 'major_id' => $first, 'items' => [
            ['course_id' => $b->id, 'semester_no' => 1, 'is_oriented' => true], ['course_id' => $a->id, 'semester_no' => 1],
        ]])->assertOk()->assertJsonPath('data.0.is_oriented', true)->assertJsonPath('data.1.is_oriented', false)->assertJsonPath('data.0.code', 'BBB101')->assertJsonPath('data.1.code', 'AAA101');

        // Another major, and the next batch of the same major, are separate lists.
        $this->getJson("/api/foundation-courses?batch_id={$batch}&major_id={$second}")->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("/api/foundation-courses?batch_id={$nextBatch}&major_id={$first}")->assertOk()->assertJsonCount(0, 'data');
        $this->putJson('/api/foundation-courses', ['batch_id' => $nextBatch, 'major_id' => $first, 'items' => [['course_id' => $a->id, 'semester_no' => 2]]])->assertOk();
        $this->getJson("/api/foundation-courses?batch_id={$batch}&major_id={$first}")->assertJsonCount(2, 'data');
        $this->putJson('/api/foundation-courses', ['batch_id' => $nextBatch, 'major_id' => $first, 'items' => []])->assertOk();

        // A listed course cannot be deleted until it is taken off the list.
        $this->deleteJson("/api/courses/{$a->id}")->assertStatus(422);
        $this->putJson('/api/foundation-courses', ['batch_id' => $batch, 'major_id' => $first, 'items' => []])->assertOk()->assertJsonCount(0, 'data');
        $this->deleteJson("/api/courses/{$a->id}")->assertOk();
    }

    public function test_score_form_loads_year_one_from_the_foundation_list(): void
    {
        $major = Major::query()->firstOrFail();
        $batch = Batch::query()->firstOrFail();
        $a = $this->course('AAA101');
        $this->actingAs($this->admin)->putJson('/api/foundation-courses', ['batch_id' => $batch->id, 'major_id' => $major->id, 'items' => [
            ['course_id' => $a->id, 'semester_no' => 2],
        ]])->assertOk();

        $url = '/api/certificate-records/setup-subjects?source=foundation&major='.urlencode($major->name_en).'&batch='.$batch->name_en;
        $this->getJson("{$url}&semester=2")->assertOk()->assertJsonPath('data.0.code', 'AAA101')->assertJsonPath('data.0.credits', 3);
        $this->getJson("{$url}&semester=1")->assertOk()->assertJsonCount(0, 'data');
        $this->getJson("{$url}&semester=3")->assertStatus(422); // Year I only
    }

    public function test_invalid_lists_are_rejected(): void
    {
        $major = Major::query()->value('id');
        $batch = Batch::query()->value('id');
        $a = $this->course('AAA101');

        $this->actingAs($this->admin)->putJson('/api/foundation-courses', ['batch_id' => $batch, 'major_id' => $major, 'items' => [
            ['course_id' => $a->id, 'semester_no' => 1], ['course_id' => $a->id, 'semester_no' => 2],
        ]])->assertStatus(422);
        $this->putJson('/api/foundation-courses', ['batch_id' => $batch, 'major_id' => $major, 'items' => [['course_id' => $a->id, 'semester_no' => 3]]])->assertStatus(422);
        $this->putJson('/api/foundation-courses', ['major_id' => $major, 'items' => []])->assertStatus(422)->assertJsonValidationErrors('batch_id');
    }

    public function test_lists_only_the_batches_and_majors_that_have_courses(): void
    {
        $major = Major::query()->firstOrFail();
        $batch = Batch::query()->firstOrFail();
        $this->actingAs($this->admin)->getJson('/api/foundation-courses/lists')->assertOk()->assertJsonCount(0, 'data');

        $this->putJson('/api/foundation-courses', ['batch_id' => $batch->id, 'major_id' => $major->id, 'items' => [
            ['course_id' => $this->course('AAA101')->id, 'semester_no' => 1], ['course_id' => $this->course('BBB101')->id, 'semester_no' => 2],
        ]])->assertOk();

        $this->getJson('/api/foundation-courses/lists')->assertOk()->assertJsonCount(1, 'data')
            ->assertJsonPath('data.0.batch_id', $batch->id)->assertJsonPath('data.0.major_id', $major->id)
            ->assertJsonPath('data.0.semester_1', 1)->assertJsonPath('data.0.semester_2', 1);
    }

    public function test_requires_permission(): void
    {
        $user = User::where('email', 'staff@example.com')->firstOrFail();

        $this->actingAs($user)->getJson('/api/foundation-courses?major_id=1')->assertForbidden();
        $this->getJson('/api/foundation-courses/lists')->assertForbidden();
        $this->actingAs($user)->putJson('/api/foundation-courses', ['major_id' => 1, 'items' => []])->assertForbidden();
    }
}
