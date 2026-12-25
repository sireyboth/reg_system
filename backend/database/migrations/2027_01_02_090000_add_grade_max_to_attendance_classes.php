<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The lecturer's own split of the 100 E-Grade marks of a class. Empty = the standard one (attendance.grade_max). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->json('grade_max')->nullable());
    }

    public function down(): void
    {
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->dropColumn('grade_max'));
    }
};
