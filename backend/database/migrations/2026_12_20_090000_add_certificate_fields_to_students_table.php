<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Bilingual details printed on certificates and transcripts. All optional on the student record; the
 * Outgoing Letters "take number" form asks for the ones a certificate needs.
 *
 * The older single-language columns (surname, given_name, place_of_birth, address) are kept: their values are
 * copied here once, the Khmer text into the *_kh column and everything else into the English one.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->string('en_surname', 100)->nullable()->after('given_name');
            $table->string('en_given_name', 100)->nullable()->after('en_surname');
            $table->string('kh_surname', 100)->nullable()->after('en_given_name');
            $table->string('kh_given_name', 100)->nullable()->after('kh_surname');
            $table->string('place_of_birth_en')->nullable()->after('place_of_birth');
            $table->string('place_of_birth_kh')->nullable()->after('place_of_birth_en');
            $table->text('current_address_en')->nullable()->after('address');
            $table->text('current_address_kh')->nullable()->after('current_address_en');
            $table->string('academic_year', 20)->nullable()->after('current_address_kh'); // e.g. 2022-2026
        });

        DB::table('students')->orderBy('id')->chunkById(500, function ($students) {
            foreach ($students as $s) {
                $changes = [];
                if ($s->surname !== null) {
                    $changes['en_surname'] = $s->surname;
                }
                if ($s->given_name !== null) {
                    $changes['en_given_name'] = $s->given_name;
                }
                foreach (['place_of_birth' => 'place_of_birth', 'address' => 'current_address'] as $old => $new) {
                    if (filled($s->{$old})) {
                        $changes[$new.(preg_match('/\p{Khmer}/u', $s->{$old}) ? '_kh' : '_en')] = $s->{$old};
                    }
                }
                if ($changes !== []) {
                    DB::table('students')->where('id', $s->id)->update($changes);
                }
            }
        });
    }

    public function down(): void
    {
        Schema::table('students', fn (Blueprint $table) => $table->dropColumn([
            'en_surname', 'en_given_name', 'kh_surname', 'kh_given_name',
            'place_of_birth_en', 'place_of_birth_kh', 'current_address_en', 'current_address_kh', 'academic_year',
        ]));
    }
};
