<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

/**
 * Random code in each exam period's public student link (/exam-schedule/{public_code}), so every
 * term gets its own link and nobody can find other periods by counting ids.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->string('public_code', 16)->nullable()->unique()->after('id');
        });

        DB::table('exam_periods')->whereNull('public_code')->pluck('id')->each(function ($id) {
            DB::table('exam_periods')->where('id', $id)->update(['public_code' => Str::random(10)]);
        });
    }

    public function down(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->dropUnique(['public_code']);
            $table->dropColumn('public_code');
        });
    }
};
