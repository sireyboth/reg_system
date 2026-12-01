<?php

namespace Database\Factories;

use App\Models\Batch;
use App\Models\Campus;
use App\Models\DegreeType;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Shift;
use App\Models\Student;
use Illuminate\Database\Eloquent\Factories\Factory;

/**
 * Picks existing dropdown values when there are any, otherwise creates a minimal set,
 * so it works both in tests and on top of DemoStudentSeeder.
 *
 * @extends Factory<Student>
 */
class StudentFactory extends Factory
{
    protected $model = Student::class;

    public function definition(): array
    {
        $pick = function (string $model, array $create) {
            return fn () => $model::query()->inRandomOrder()->value('id') ?? $model::create($create)->id;
        };

        return [
            'student_code' => 'ST'.$this->faker->unique()->numerify('######'),
            'batch_id' => $pick(Batch::class, ['code' => 'G1', 'name_en' => 'Generation 1']),
            'name_kh' => 'និស្សិត '.$this->faker->firstName(),
            'name_en' => $this->faker->name(),
            'gender' => $this->faker->randomElement(['M', 'F']),
            'date_of_birth' => $this->faker->dateTimeBetween('-30 years', '-18 years')->format('Y-m-d'),
            'degree_type_id' => $pick(DegreeType::class, ['code' => 'BACH', 'name_en' => 'Bachelor']),
            'shift_id' => $pick(Shift::class, ['code' => 'MOR', 'name_en' => 'Morning']),
            'major_id' => fn () => Major::query()->inRandomOrder()->value('id') ?? Major::create([
                'code' => 'CS', 'name_en' => 'Computer Science',
                'faculty_id' => Faculty::firstOrCreate(['code' => 'FST'], ['name_en' => 'Science'])->id,
            ])->id,
            'campus_id' => $pick(Campus::class, ['code' => 'MAIN', 'name_en' => 'Main Campus']),
            'intake_id' => $pick(Intake::class, ['code' => 'OCT', 'name_en' => 'October']),
            'status' => 'active',
            'registered_at' => $this->faker->dateTimeBetween('-3 years', 'now')->format('Y-m-d'),
            'nationality' => 'Cambodian',
            'phone' => '0'.$this->faker->numerify('########'),
        ];
    }

    /** Adds Y1S1 up to a random later semester to the history. */
    public function withHistory(): static
    {
        return $this->afterCreating(function (Student $student) {
            $count = $this->faker->numberBetween(1, 4);
            for ($i = 0; $i < $count; $i++) {
                $student->termRecords()->create([
                    'year_level' => intdiv($i, 2) + 1,
                    'semester' => $i % 2 + 1,
                    'status' => 'active',
                ]);
            }
        });
    }
}
