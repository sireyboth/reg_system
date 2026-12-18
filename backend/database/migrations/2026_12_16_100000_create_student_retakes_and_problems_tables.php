<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Retake / Add Subject lines and Student's Problem notes.
 *
 * Both hang off a student's own registration and are kept OUT of the registration itself: a student
 * who retakes a failed subject with another batch's class is not registered twice, and none of this
 * is read by the official reports (they count registrations and their semester statuses only).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('student_retakes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->string('type', 10);                               // retake | add (config students.retake_types)
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            // Nullable only for lines imported from Excel, where the subject is written in the note.
            $table->string('subject')->nullable();
            // The batch whose class the student joined for this subject (e.g. a B21 student with B23).
            $table->foreignId('with_batch_id')->nullable()->constrained('batches')->nullOnDelete();
            $table->string('note', 500)->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['student_id', 'type']);
            // The same subject is not recorded twice for the same year, semester and type.
            $table->unique(['student_id', 'type', 'year_level', 'semester', 'subject'], 'student_retakes_line_unique');
        });

        Schema::create('student_problems', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->text('note');
            $table->timestamp('solved_at')->nullable();
            $table->foreignId('solved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index('student_id');
            $table->index('solved_at');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('student_problems');
        Schema::dropIfExists('student_retakes');
    }
};
