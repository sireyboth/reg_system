<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Monthly report: a student row holds only the student's state today, so last month's figures cannot be
 * worked out later. Once a month (after the main lists of every campus are imported) the student list is
 * saved as a snapshot: one row per registration with the fields the report counts. The report compares
 * snapshots.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('student_snapshots', function (Blueprint $table) {
            $table->id();
            $table->char('month', 7)->unique();                 // "2026-12"
            $table->unsignedInteger('row_count')->default(0);
            $table->string('note')->nullable();
            $table->foreignId('taken_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('taken_at');
            $table->timestamps();
        });

        Schema::create('student_snapshot_rows', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_snapshot_id')->constrained()->cascadeOnDelete();
            // No foreign key: a deleted student must not change a past month.
            $table->unsignedBigInteger('student_id')->nullable();
            $table->string('student_code', 30);
            $table->char('gender', 1)->nullable();
            $table->unsignedBigInteger('campus_id')->nullable();
            $table->unsignedBigInteger('faculty_id')->nullable();
            $table->unsignedBigInteger('major_id')->nullable();
            $table->unsignedBigInteger('shift_id')->nullable();
            $table->unsignedBigInteger('batch_id')->nullable();
            $table->unsignedBigInteger('degree_type_id')->nullable();
            $table->unsignedTinyInteger('year_level')->nullable();
            $table->unsignedTinyInteger('semester')->nullable();
            $table->string('status', 30)->nullable();           // New / Old
            $table->string('term_status', 30)->nullable();      // status of the current semester
            $table->boolean('is_paid')->default(false);         // PAID From ACC is filled in
            $table->boolean('is_absent')->default(false);       // Absent is filled in
            $table->boolean('is_transfer')->default(false);     // came from another school

            $table->index(['student_snapshot_id', 'campus_id']);
            $table->index(['student_snapshot_id', 'student_code']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('student_snapshot_rows');
        Schema::dropIfExists('student_snapshots');
    }
};
