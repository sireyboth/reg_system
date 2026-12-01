<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('students', function (Blueprint $table) {
            $table->id();

            // The add-student form requires all of these. A few are nullable in the database only
            // because older records imported from Excel leave them blank (Status, Intake, Date Register...).
            //
            // One person can be registered more than once under the same ID (for example a second
            // major), so the ID alone is not unique: ID + Status + Major is.
            $table->string('student_code', 30);                     // ID
            $table->foreignId('batch_id')->constrained()->restrictOnDelete();
            $table->string('name_kh');
            $table->string('name_en');
            $table->char('gender', 1);                              // M / F
            $table->date('date_of_birth')->nullable();              // Age is calculated, never stored
            $table->foreignId('degree_type_id')->nullable()->constrained()->restrictOnDelete();
            $table->foreignId('shift_id')->constrained()->restrictOnDelete();
            $table->foreignId('major_id')->constrained()->restrictOnDelete(); // Faculty comes from the major
            $table->foreignId('campus_id')->constrained('campuses')->restrictOnDelete();
            $table->foreignId('intake_id')->nullable()->constrained()->restrictOnDelete();
            $table->string('status', 30)->nullable();               // lookup_options code, type student_status (New...)
            $table->date('registered_at')->nullable();              // Date Register

            // Current placement: a copy of the latest term record, kept in sync automatically,
            // so lists and reports don't need to scan the history.
            $table->unsignedTinyInteger('current_year_level')->nullable();
            $table->unsignedTinyInteger('current_semester')->nullable();
            $table->foreignId('class_group_id')->nullable()->constrained()->restrictOnDelete(); // GROUP

            // Optional
            $table->string('nationality', 60)->nullable();
            $table->string('phone', 30)->nullable();                // Personal
            $table->string('father_phone', 30)->nullable();
            $table->string('mother_phone', 30)->nullable();
            $table->string('place_of_birth')->nullable();           // ទីកន្លែងកំណើត
            $table->text('address')->nullable();                    // អាសយដ្ឋាន
            $table->string('occupation')->nullable();               // មុខរបរនិស្សិត
            $table->string('marital_status', 20)->nullable();       // ស្ថានភាពគ្រួសារ
            $table->foreignId('absent_option_id')->nullable()->constrained('lookup_options')->restrictOnDelete();
            $table->foreignId('paid_option_id')->nullable()->constrained('lookup_options')->restrictOnDelete(); // PAID From ACC
            $table->text('note')->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();

            // Rule: the same ID + Status + Major cannot be registered twice. (Rows with a blank status
            // are also checked by the application, since databases treat blanks as all different.)
            $table->unique(['student_code', 'status', 'major_id']);

            // Columns the list screen and reports filter on
            $table->index('student_code');
            $table->index('batch_id');
            $table->index('major_id');
            $table->index('campus_id');
            $table->index('shift_id');
            $table->index('degree_type_id');
            $table->index('intake_id');
            $table->index('status');
            $table->index(['current_year_level', 'current_semester']);
            $table->index('name_en');
            $table->index('name_kh');
        });

        // Y1S1 ... Y5S2: one row per student per semester. This is the student's academic history.
        Schema::create('student_term_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->foreignId('academic_year_id')->nullable()->constrained()->restrictOnDelete();
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            $table->foreignId('class_group_id')->nullable()->constrained()->restrictOnDelete();
            // lookup_options code, type term_status: Active, Retake Subject, Add Subject, Dropout...
            $table->string('status', 30)->default('active');
            // When the student registered for this semester (the second Y1S1...Y5S2 set in Excel).
            $table->dateTime('registered_at')->nullable();
            $table->string('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            // A student can only be in one semester of a given academic year once.
            $table->unique(['student_id', 'academic_year_id', 'semester']);
            $table->index(['student_id', 'year_level', 'semester']);
            $table->index(['academic_year_id', 'semester', 'status']);
            $table->index('class_group_id');
        });

        // មកពីវិទ្យាល័យ ... លំដាប់ពិន្ទុរួម
        Schema::create('student_previous_educations', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('high_school')->nullable();
            $table->string('track', 30)->nullable();        // ប្រភេទថ្នាក់
            $table->string('exam_result', 10)->nullable();  // ជាប់/ធ្លាក់
            $table->unsignedSmallInteger('exam_year')->nullable();
            $table->string('certificate_no', 100)->nullable();
            $table->string('grade', 10)->nullable();        // និន្ទេស
            $table->string('overall_score', 30)->nullable(); // លំដាប់ពិន្ទុរួម
            $table->timestamps();
        });

        // មកពីសាលា, ជំនាញចាស់, ជំនាញថ្មី, ឆ្នាំទី, ឆមាសទី
        Schema::create('student_transfers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->unique()->constrained()->cascadeOnDelete();
            $table->string('from_school')->nullable();
            $table->string('old_major')->nullable();
            $table->foreignId('new_major_id')->nullable()->constrained('majors')->restrictOnDelete();
            $table->unsignedTinyInteger('entry_year_level')->nullable();
            $table->unsignedTinyInteger('entry_semester')->nullable();
            $table->string('note')->nullable();
            $table->timestamps();
        });

        // ក្រសួង / សម្តេច / សាលា (discount), type (Grade, Chairman...), ដែលអោយ, Year, Semester, Approved Dated
        Schema::create('student_scholarships', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->string('source', 20);                         // ministry / samdech / school / other
            $table->string('discount', 30)->nullable();          // "15%", "720$", "SHIFT"
            $table->string('scholarship_type', 100)->nullable(); // Grade, Chairman, GOV, Lucky Draw...
            $table->string('given_by')->nullable();              // ដែលអោយ
            $table->unsignedTinyInteger('year_level')->nullable();
            $table->unsignedTinyInteger('semester')->nullable();
            $table->boolean('is_approved')->default(false);
            $table->date('approved_at')->nullable();
            $table->string('note')->nullable();
            $table->timestamps();
            $table->index('student_id');
            $table->index('source');
        });

        Schema::create('student_status_histories', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->string('from_status', 30)->nullable();
            $table->string('to_status', 30)->nullable();
            $table->string('reason')->nullable();
            $table->date('effective_date');
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['student_id', 'effective_date']);
        });

        // Who changed what, and when. Changes to a student's related records are logged
        // against the student so one query returns the whole history.
        Schema::create('activity_logs', function (Blueprint $table) {
            $table->id();
            $table->string('subject_type');
            $table->unsignedBigInteger('subject_id');
            $table->string('record_type', 60);  // e.g. Student, StudentTermRecord
            $table->unsignedBigInteger('record_id');
            $table->string('event', 20);        // created / updated / deleted / restored
            $table->json('properties')->nullable(); // {"old": {...}, "new": {...}}
            $table->foreignId('causer_id')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->nullable();
            $table->index(['subject_type', 'subject_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('activity_logs');
        Schema::dropIfExists('student_status_histories');
        Schema::dropIfExists('student_scholarships');
        Schema::dropIfExists('student_transfers');
        Schema::dropIfExists('student_previous_educations');
        Schema::dropIfExists('student_term_records');
        Schema::dropIfExists('students');
    }
};
