<?php

namespace Database\Seeders;

use App\Models\DegreeType;
use App\Models\LookupOption;
use App\Models\Province;
use App\Models\Shift;
use App\Services\Setup\AcademicSetupTransfer;
use Illuminate\Database\Seeder;

/**
 * Academic Setup values: first the shared lists in database/data/academic-setup.json, then the
 * built-in defaults below. Safe to run again: existing rows are left as staff edited them.
 */
class AcademicSetupSeeder extends Seeder
{
    public function run(): void
    {
        // The shared lists (php artisan setup:export writes this file). Existing local rows are kept.
        // Skipped in tests so they don't depend on whatever the real lists contain.
        $shared = AcademicSetupTransfer::defaultPath();
        if (is_file($shared) && ! app()->runningUnitTests()) {
            (new AcademicSetupTransfer)->import(json_decode(file_get_contents($shared), true, flags: JSON_THROW_ON_ERROR));
        }

        $rows = [
            DegreeType::class => [
                ['code' => 'ASSOC', 'name_en' => 'Associate', 'name_kh' => 'បរិញ្ញាបត្ររង', 'duration_years' => 2],
                ['code' => 'BACH', 'name_en' => 'Bachelor', 'name_kh' => 'បរិញ្ញាបត្រ', 'duration_years' => 4],
                ['code' => 'MAST', 'name_en' => 'Master', 'name_kh' => 'បរិញ្ញាបត្រជាន់ខ្ពស់', 'duration_years' => 2],
                ['code' => 'PHD', 'name_en' => 'Doctoral', 'name_kh' => 'បណ្ឌិត', 'duration_years' => 3],
            ],
            Shift::class => [
                ['code' => 'MOR', 'name_en' => 'Morning', 'name_kh' => 'ពេលព្រឹក'],
                ['code' => 'AFT', 'name_en' => 'Afternoon', 'name_kh' => 'ពេលរសៀល'],
                ['code' => 'EVE', 'name_en' => 'Evening', 'name_kh' => 'ពេលល្ងាច'],
                ['code' => 'WKD', 'name_en' => 'Weekend', 'name_kh' => 'ចុងសប្តាហ៍'],
            ],
        ];

        foreach ($rows as $model => $items) {
            foreach ($items as $order => $item) {
                $model::query()->firstOrCreate(['code' => $item['code']], [...$item, 'sort_order' => $order]);
            }
        }

        // Normally already there from the provinces migration; this fills any that staff deleted.
        foreach (config('students.provinces') as $order => $province) {
            Province::query()->firstOrCreate(['code' => $province['code']], [...$province, 'sort_order' => $order]);
        }

        foreach (config('students.option_types') as $type => $definition) {
            foreach ($definition['defaults'] as $order => $option) {
                LookupOption::query()->firstOrCreate(
                    ['type' => $type, 'code' => $option['code']],
                    [...$option, 'sort_order' => $order],
                );
            }
        }
    }
}
