<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Cambodia's public holidays, shown on the academic calendar to every batch. Filled with the official
 * 2026 and 2027 lists; the office adds later years and moves a date the government changes.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('holidays', function (Blueprint $table) {
            $table->id();
            $table->date('date')->unique();
            $table->string('name_en', 200);
            $table->string('name_km', 200);
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        $names = [
            'new_year' => ["International New Year's Day", 'ទិវាចូលឆ្នាំសកល'],
            'genocide' => ['Victory Day over the Genocide Regime', 'ទិវាជ័យជម្នះលើរបបប្រល័យពូជសាសន៍'],
            'women' => ["International Women's Day", 'ទិវាអន្តរជាតិនារី'],
            'khmer_new_year' => ['Khmer New Year', 'ពិធីបុណ្យចូលឆ្នាំថ្មី ប្រពៃណីជាតិ'],
            'labour' => ['International Labour Day', 'ទិវាពលកម្មអន្តរជាតិ'],
            'labour_visak' => ['Labour Day and Visakha Bochea Day', 'ទិវាពលកម្មអន្តរជាតិ និងពិធីបុណ្យវិសាខបូជា'],
            'visak' => ['Visakha Bochea Day', 'ពិធីបុណ្យវិសាខបូជា'],
            'ploughing' => ['Royal Ploughing Ceremony', 'ព្រះរាជពិធីច្រត់ព្រះនង្គ័ល'],
            'king_birthday' => ["King Norodom Sihamoni's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម ព្រះមហាក្សត្រ'],
            'queen_mother' => ["Queen Mother's Birthday", 'ព្រះរាជពិធីបុណ្យចម្រើនព្រះជន្ម សម្ដេចព្រះមហាក្សត្រី ព្រះវររាជមាតា'],
            'constitution' => ['Constitution Day', 'ទិវាប្រកាសរដ្ឋធម្មនុញ្ញ'],
            'pchum_ben' => ['Pchum Ben Festival', 'ពិធីបុណ្យភ្ជុំបិណ្ឌ'],
            'king_father' => ['Commemoration Day of the King Father', 'ទិវាគោរពព្រះវិញ្ញាណក្ខន្ធ ព្រះបរមរតនកោដ្ឋ'],
            'coronation' => ["King's Coronation Day", 'ព្រះរាជពិធីគ្រងព្រះបរមរាជសម្បត្តិ'],
            'independence' => ['National Independence Day', 'ពិធីបុណ្យឯករាជ្យជាតិ'],
            'water' => ['Water Festival (Bon Om Touk)', 'ព្រះរាជពិធីបុណ្យអុំទូក បណ្ដែតប្រទីប និងសំពះព្រះខែ'],
            'peace' => ['Peace Day in Cambodia', 'ទិវាសន្តិភាពនៅកម្ពុជា'],
        ];
        $dates = [
            '2026' => [
                '01-01' => 'new_year', '01-07' => 'genocide', '03-08' => 'women',
                '04-14' => 'khmer_new_year', '04-15' => 'khmer_new_year', '04-16' => 'khmer_new_year',
                '05-01' => 'labour_visak', '05-05' => 'ploughing', '05-14' => 'king_birthday', '06-18' => 'queen_mother',
                '09-24' => 'constitution', '10-10' => 'pchum_ben', '10-11' => 'pchum_ben', '10-12' => 'pchum_ben',
                '10-15' => 'king_father', '10-29' => 'coronation', '11-09' => 'independence',
                '11-23' => 'water', '11-24' => 'water', '11-25' => 'water', '12-29' => 'peace',
            ],
            '2027' => [
                '01-01' => 'new_year', '01-07' => 'genocide', '03-08' => 'women',
                '04-14' => 'khmer_new_year', '04-15' => 'khmer_new_year', '04-16' => 'khmer_new_year',
                '05-01' => 'labour', '05-14' => 'king_birthday', '05-20' => 'visak', '05-24' => 'ploughing', '06-18' => 'queen_mother',
                '09-24' => 'constitution', '09-29' => 'pchum_ben', '09-30' => 'pchum_ben', '10-01' => 'pchum_ben',
                '10-15' => 'king_father', '10-29' => 'coronation', '11-09' => 'independence',
                '11-12' => 'water', '11-13' => 'water', '11-14' => 'water', '12-29' => 'peace',
            ],
        ];
        $rows = [];
        foreach ($dates as $year => $days) {
            foreach ($days as $day => $key) {
                $rows[] = ['date' => "{$year}-{$day}", 'name_en' => $names[$key][0], 'name_km' => $names[$key][1], 'created_at' => now(), 'updated_at' => now()];
            }
        }
        DB::table('holidays')->insert($rows);
    }

    public function down(): void
    {
        Schema::dropIfExists('holidays');
    }
};
