<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Marks an Oriented Subject on a foundation list. It is on the list row, not on the course: the same course can be
 * oriented for one major and a general subject for another.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('foundation_courses', function (Blueprint $table) {
            $table->boolean('is_oriented')->default(false)->after('semester_no');
        });
    }

    public function down(): void
    {
        Schema::table('foundation_courses', function (Blueprint $table) {
            $table->dropColumn('is_oriented');
        });
    }
};
