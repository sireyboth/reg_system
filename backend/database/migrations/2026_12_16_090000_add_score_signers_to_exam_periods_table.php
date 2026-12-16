<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** The four signature blocks under the score list: [{heading, position, name}, ...], like roster_signers. */
    public function up(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->json('score_signers')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->dropColumn('score_signers');
        });
    }
};
