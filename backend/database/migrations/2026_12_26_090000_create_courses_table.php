<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Academic Setup > Courses: one row per course code (a catalogue for the score input page's autocomplete).
 * Standalone on purpose: it has no major, degree or semester, and curriculum_subjects is not touched.
 *
 * certificate_subject_results keeps its own code / title text as the historical record of what was typed;
 * course_id is only an extra link, and RESTRICT stops the database from deleting a course that scores use.
 * Existing scores are linked by `php artisan courses:backfill`, not by this migration.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('courses', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->unique();               // normalized: trimmed, no inner spaces, uppercase
            $table->string('title');
            $table->decimal('credits', 4, 1);
            $table->string('source', 20)->default('manual');    // manual | score_input
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::table('certificate_subject_results', function (Blueprint $table) {
            $table->foreignId('course_id')->nullable()->after('certificate_record_id')->constrained('courses')->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('certificate_subject_results', function (Blueprint $table) {
            $table->dropConstrainedForeignId('course_id');
        });
        Schema::dropIfExists('courses');
    }
};
