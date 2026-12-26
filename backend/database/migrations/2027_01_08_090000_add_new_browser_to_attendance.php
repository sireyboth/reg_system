<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Marks a scan from a browser that student ID never used before, for the lecturer and the office to check. */
return new class extends Migration
{
    public function up(): void
    {
        // Signed in, but not scanned yet: the next scan gets the mark.
        Schema::table('attendance_devices', fn (Blueprint $table) => $table->boolean('is_new')->default(false));
        Schema::table('attendance_records', fn (Blueprint $table) => $table->boolean('new_browser')->default(false));
    }

    public function down(): void
    {
        Schema::table('attendance_records', fn (Blueprint $table) => $table->dropColumn('new_browser'));
        Schema::table('attendance_devices', fn (Blueprint $table) => $table->dropColumn('is_new'));
    }
};
