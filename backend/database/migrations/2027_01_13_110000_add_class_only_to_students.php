<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A student the office typed into a class list because they are not in the main list (very old batches).
 * Part of the registration key, so such a record never stops the real one from being imported or added later.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->boolean('class_only')->default(false);
        });
        Schema::table('students', function (Blueprint $table) {
            $table->dropUnique(['student_code', 'major_id', 'batch_id']);
            $table->unique(['student_code', 'major_id', 'batch_id', 'class_only']);
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropUnique(['student_code', 'major_id', 'batch_id', 'class_only']);
            $table->unique(['student_code', 'major_id', 'batch_id']);
        });
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn('class_only');
        });
    }
};
