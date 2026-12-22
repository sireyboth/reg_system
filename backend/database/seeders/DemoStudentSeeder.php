<?php

namespace Database\Seeders;

use App\Models\AcademicYear;
use App\Models\Batch;
use App\Models\Campus;
use App\Models\ClassGroup;
use App\Models\Faculty;
use App\Models\Intake;
use App\Models\Major;
use App\Models\Student;
use Illuminate\Database\Seeder;

/**
 * Sample faculties, majors and students for local development only.
 * Run with: php artisan db:seed --class=DemoStudentSeeder
 */
class DemoStudentSeeder extends Seeder
{
    public function run(): void
    {
        Campus::firstOrCreate(['code' => 'TK'], ['name_en' => 'TK']);
        Campus::firstOrCreate(['code' => 'SMC'], ['name_en' => 'SMC']);

        $faculties = [
            'FST' => ['Faculty of Science and Technology', 'មហាវិទ្យាល័យវិទ្យាសាស្ត្រ និងបច្ចេកវិទ្យា', [
                'CS' => ['Computer Science', 'វិទ្យាសាស្ត្រកុំព្យូទ័រ'],
                'IT' => ['Information Technology', 'បច្ចេកវិទ្យាព័ត៌មាន'],
            ]],
            'FBM' => ['Faculty of Business and Management', 'មហាវិទ្យាល័យពាណិជ្ជកម្ម និងគ្រប់គ្រង', [
                'ACC' => ['Accounting', 'គណនេយ្យ'],
                'MGT' => ['Management', 'គ្រប់គ្រង'],
            ]],
        ];

        foreach ($faculties as $code => [$en, $kh, $majors]) {
            $faculty = Faculty::firstOrCreate(['code' => $code], ['name_en' => $en, 'name_kh' => $kh]);
            foreach ($majors as $majorCode => [$majorEn, $majorKh]) {
                Major::firstOrCreate(['code' => $majorCode], ['name_en' => $majorEn, 'name_kh' => $majorKh, 'faculty_id' => $faculty->id]);
            }
        }

        foreach ([10, 11, 12] as $i => $gen) {
            Batch::firstOrCreate(['code' => "G{$gen}"], ['name_en' => "Generation {$gen}", 'name_kh' => "ជំនាន់ទី {$gen}", 'start_year' => 2024 + $i]);
            $year = 2024 + $i;
            AcademicYear::firstOrCreate(['code' => "{$year}-".($year + 1)], [
                'name_en' => "{$year}-".($year + 1),
                'start_date' => "{$year}-10-01",
                'end_date' => ($year + 1).'-09-30',
                'is_current' => $year === 2026,
            ]);
            Intake::firstOrCreate(['code' => "OCT{$year}"], ['name_en' => "October {$year}", 'start_date' => "{$year}-10-01"]);
        }

        foreach (Major::all() as $major) {
            foreach ([1, 2] as $level) {
                ClassGroup::firstOrCreate(['code' => "{$major->code}-Y{$level}-A"], [
                    'name_en' => "{$major->code} Year {$level} A",
                    'major_id' => $major->id,
                    'year_level' => $level,
                ]);
            }
        }

        if (Student::count() === 0) {
            Student::factory()->count(40)->withHistory()->create();
            // DatabaseSeeder runs without model events, so sync the current placement by hand.
            Student::query()->each(fn (Student $student) => $student->syncCurrentPlacement());
        }
    }
}
