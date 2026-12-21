<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The printed course rows and totals of a Transcript letter, saved the first time it is printed so a later score
 * edit cannot change an issued transcript (see App\Services\Letters\TranscriptBuilder). Null until first printed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->json('snap_transcript')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->dropColumn('snap_transcript');
        });
    }
};
