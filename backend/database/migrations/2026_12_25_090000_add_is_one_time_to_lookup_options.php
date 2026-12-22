<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Which letter types are one-time documents (issued only once per certificate record) is now stored on the type
 * itself instead of a config list. The registrar decided the four below. The column lives on lookup_options
 * because letter types are rows of that table; it is only read for type = 'letter_type'.
 */
return new class extends Migration
{
    private const ONE_TIME = ['foundation', 'pro_certificate_aa', 'pro_certificate_ba', 'original_certificate'];

    public function up(): void
    {
        Schema::table('lookup_options', function (Blueprint $table) {
            $table->boolean('is_one_time')->default(false)->after('name_kh');
        });

        DB::table('lookup_options')->where('type', 'letter_type')->whereIn('code', self::ONE_TIME)->update(['is_one_time' => true]);
    }

    public function down(): void
    {
        Schema::table('lookup_options', function (Blueprint $table) {
            $table->dropColumn('is_one_time');
        });
    }
};
