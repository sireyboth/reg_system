<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Exam Management (retake exams). Stands on its own: candidates come from the exam import,
 * not from the students table.
 *
 * Conflict rules the database itself enforces (the service layer checks them first so the
 * user gets a clear message):
 *  - a registration is placed at most once                    (exam_assignments.registration_id unique)
 *  - one student, one exam per day + time slot                (candidate_id, exam_day_id, time_slot_id)
 *  - one seat per room per day + time slot                    (room_id, exam_day_id, time_slot_id, seat_no)
 * Time slots of a period never overlap (checked when they are saved), so "same slot" is the same
 * as "overlapping time". Seats run 1..room capacity, so a room can never hold more than its capacity.
 */
return new class extends Migration
{
    public function up(): void
    {
        // ---- Master data -------------------------------------------------------------------------

        Schema::create('lecturers', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->unique();        // Lecturer ID (អត្តលេខសាស្ត្រាចារ្យ)
            $table->string('name_en');
            $table->string('name_kh')->nullable();
            $table->string('phone', 30)->nullable();
            $table->boolean('is_active')->default(true);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
            $table->index('name_en');
        });

        Schema::create('exam_subjects', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->nullable()->unique();
            $table->string('name_en');
            $table->string('name_kh')->nullable();
            $table->boolean('is_active')->default(true);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
            $table->unique('name_en');
        });

        Schema::create('exam_rooms', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->unique();        // លេខបន្ទប់
            $table->string('building')->nullable();
            $table->unsignedSmallInteger('capacity');    // seats 1..capacity
            $table->boolean('is_active')->default(true);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
        });

        // Names written differently in import files ("Dr. Sok Dara") remembered against the real record.
        Schema::create('exam_name_aliases', function (Blueprint $table) {
            $table->id();
            $table->string('kind', 20);                  // lecturer | subject
            $table->string('alias');                     // normalised: lower case, single spaces
            $table->unsignedBigInteger('target_id');
            $table->timestamps();
            $table->unique(['kind', 'alias']);
        });

        // ---- Exam period and its timetable -----------------------------------------------------------

        Schema::create('exam_periods', function (Blueprint $table) {
            $table->id();
            $table->string('title');                     // បញ្ជីរាយនាម... ប្រឡងសងលើកទី១
            $table->string('term_title')->nullable();    // ឆ្នាំទី១ ឆមាសទី២ ជំនាន់២៣
            $table->date('start_date');
            $table->date('end_date');
            $table->string('status', 20)->default('draft'); // draft | locked | closed
            $table->timestamp('locked_at')->nullable();
            $table->foreignId('locked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->text('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index('status');
            $table->index('start_date');
        });

        Schema::create('exam_time_slots', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->time('start_time');
            $table->time('end_time');
            $table->timestamps();
            $table->unique(['exam_period_id', 'start_time']);
        });

        Schema::create('exam_days', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->date('exam_date');
            $table->string('lunar_date_text')->nullable(); // manual correction of the calculated Khmer lunar date
            $table->timestamps();
            $table->unique(['exam_period_id', 'exam_date']);
        });

        // ---- Import, candidates, registrations ------------------------------------------------------

        Schema::create('exam_imports', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->string('file_name');
            $table->unsignedInteger('total_rows')->default(0);
            $table->unsignedInteger('imported_rows')->default(0);
            $table->unsignedInteger('skipped_rows')->default(0);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
        });

        Schema::create('exam_candidates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->string('student_code', 30);
            $table->string('full_name');
            $table->string('phone', 30)->nullable();
            $table->string('major')->nullable();
            $table->string('batch', 60)->nullable();
            $table->timestamps();
            $table->unique(['exam_period_id', 'student_code']);
            $table->index('full_name');
        });

        Schema::create('exam_registrations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exam_candidate_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exam_subject_id')->constrained()->restrictOnDelete();
            $table->foreignId('lecturer_id')->nullable()->constrained()->restrictOnDelete();
            $table->foreignId('exam_import_id')->nullable()->constrained()->nullOnDelete();
            $table->boolean('is_paid')->default(false);
            $table->timestamp('paid_marked_at')->nullable();
            $table->foreignId('paid_marked_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['exam_candidate_id', 'exam_subject_id']);
            $table->index(['exam_period_id', 'is_paid']);
        });

        // ---- Schedule ---------------------------------------------------------------------------------

        // One subject + lecturer in one room at one day + time slot. One roster row each.
        Schema::create('exam_sections', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exam_day_id')->constrained()->restrictOnDelete();
            $table->foreignId('exam_time_slot_id')->constrained()->restrictOnDelete();
            $table->foreignId('exam_room_id')->constrained()->restrictOnDelete();
            $table->foreignId('exam_subject_id')->constrained()->restrictOnDelete();
            $table->foreignId('lecturer_id')->nullable()->constrained()->restrictOnDelete();
            $table->timestamp('attendance_saved_at')->nullable();
            $table->foreignId('attendance_saved_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['exam_day_id', 'exam_time_slot_id', 'exam_room_id', 'exam_subject_id', 'lecturer_id'], 'exam_sections_place_unique');
        });

        Schema::create('exam_assignments', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exam_registration_id')->unique()->constrained()->cascadeOnDelete();
            $table->foreignId('exam_section_id')->constrained()->cascadeOnDelete();
            // Copied from the section / registration so the unique keys below can be enforced.
            $table->foreignId('exam_candidate_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exam_day_id')->constrained()->restrictOnDelete();
            $table->foreignId('exam_time_slot_id')->constrained()->restrictOnDelete();
            $table->foreignId('exam_room_id')->constrained()->restrictOnDelete();
            $table->unsignedSmallInteger('seat_no');
            $table->string('attendance', 10)->default('present'); // present | reject | delay
            $table->boolean('added_after_lock')->default(false);
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['exam_candidate_id', 'exam_day_id', 'exam_time_slot_id'], 'exam_assignments_student_time_unique');
            $table->unique(['exam_room_id', 'exam_day_id', 'exam_time_slot_id', 'seat_no'], 'exam_assignments_seat_unique');
            $table->index('exam_section_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('exam_assignments');
        Schema::dropIfExists('exam_sections');
        Schema::dropIfExists('exam_registrations');
        Schema::dropIfExists('exam_candidates');
        Schema::dropIfExists('exam_imports');
        Schema::dropIfExists('exam_days');
        Schema::dropIfExists('exam_time_slots');
        Schema::dropIfExists('exam_periods');
        Schema::dropIfExists('exam_name_aliases');
        Schema::dropIfExists('exam_rooms');
        Schema::dropIfExists('exam_subjects');
        Schema::dropIfExists('lecturers');
    }
};
