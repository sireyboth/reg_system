<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendance_sessions', function (Blueprint $table) {
            // makeup / substitute (config attendance.day_kinds); empty = a normal class day of the schedule.
            $table->string('kind', 20)->nullable();
            $table->string('kind_note', 150)->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('attendance_sessions', fn (Blueprint $table) => $table->dropColumn(['kind', 'kind_note']));
    }
};
