<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Certificate Affair, step 1: curriculum subjects, the grade scale, students' subject results,
 * the per-semester "paid" flag and the student's English surname / given name.
 *
 * Named curriculum_subjects because exam_subjects already exists for the retake-exam module.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('curriculum_subjects', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30);
            $table->string('name_en');
            $table->string('name_kh')->nullable();
            $table->foreignId('major_id')->constrained()->restrictOnDelete();
            $table->foreignId('degree_type_id')->constrained()->restrictOnDelete();
            $table->string('semester', 4);                            // Y1S1 ... Y4S2
            $table->unsignedTinyInteger('semester_no');               // 1..8, used for ordering and "through N" counts
            $table->unsignedInteger('display_order')->default(0);
            $table->decimal('credits', 4, 1)->default(3);
            $table->boolean('is_special')->default(false);            // internship / thesis / report / practicum
            // Optional curriculum version: the subject applies to batches from..to (compared by start_year).
            $table->foreignId('from_batch_id')->nullable()->constrained('batches')->restrictOnDelete();
            $table->foreignId('to_batch_id')->nullable()->constrained('batches')->restrictOnDelete();
            $table->boolean('is_active')->default(true);
            $table->timestamps();

            $table->index(['major_id', 'degree_type_id', 'semester_no', 'display_order'], 'subjects_curriculum_index');
        });

        Schema::create('grade_scale', function (Blueprint $table) {
            $table->id();
            $table->decimal('min_score', 5, 2)->unique();
            $table->string('letter', 3);
            $table->decimal('grade_point', 3, 2);
        });

        // The scale is data the code depends on, so it ships with the migration.
        $scale = [
            [96, 'A+', 4.00], [90, 'A', 3.75], [85, 'A-', 3.50], [80, 'B+', 3.25], [75, 'B', 3.00], [70, 'B-', 2.75],
            [65, 'C+', 2.50], [60, 'C', 2.25], [55, 'C-', 2.00], [50, 'D', 1.75], [0, 'F', 0.00],
        ];
        DB::table('grade_scale')->insert(array_map(
            fn ($r) => ['min_score' => $r[0], 'letter' => $r[1], 'grade_point' => $r[2]],
            $scale,
        ));

        // One row per attempt. Only the highest attempt_no of a subject counts.
        Schema::create('student_subject_results', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->foreignId('subject_id')->constrained('curriculum_subjects')->restrictOnDelete();
            $table->unsignedTinyInteger('attempt_no')->default(1);
            $table->decimal('score', 5, 2)->nullable();               // 0-100, or null when a special code is used
            $table->string('special_code', 4)->nullable();            // R S U W WF AUD I IP WP TR
            $table->string('letter', 4)->nullable();                  // calculated from the score, never typed
            $table->decimal('grade_point', 3, 2)->nullable();         // calculated; null for special codes
            $table->decimal('credits', 4, 1)->nullable();             // only typed for special subjects
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['student_id', 'subject_id', 'attempt_no']);
        });

        Schema::table('student_term_records', function (Blueprint $table) {
            $table->boolean('is_paid')->default(false)->after('status'); // copied by hand from the WU system
        });

        Schema::table('students', function (Blueprint $table) {
            $table->string('surname', 100)->nullable()->after('name_en');
            $table->string('given_name', 100)->nullable()->after('surname');
        });
    }

    public function down(): void
    {
        Schema::table('students', fn (Blueprint $table) => $table->dropColumn(['surname', 'given_name']));
        Schema::table('student_term_records', fn (Blueprint $table) => $table->dropColumn('is_paid'));
        Schema::dropIfExists('student_subject_results');
        Schema::dropIfExists('grade_scale');
        Schema::dropIfExists('curriculum_subjects');
    }
};
