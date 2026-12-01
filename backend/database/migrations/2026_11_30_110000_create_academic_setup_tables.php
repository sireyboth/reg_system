<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Master data for the dropdowns on the student form. Every table shares the same
 * base columns (code, English / Khmer name, active flag, sort order) so one
 * generic setup screen can manage them all.
 */
return new class extends Migration
{
    private function baseColumns(Blueprint $table): void
    {
        $table->id();
        $table->string('code', 30)->nullable()->unique();
        $table->string('name_en');
        $table->string('name_kh')->nullable();
        $table->boolean('is_active')->default(true);
        $table->unsignedSmallInteger('sort_order')->default(0);
    }

    public function up(): void
    {
        Schema::create('campuses', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->timestamps();
        });

        Schema::create('faculties', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->timestamps();
        });

        Schema::create('majors', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->foreignId('faculty_id')->constrained()->restrictOnDelete();
            $table->timestamps();
            $table->index('faculty_id');
        });

        // Associate, Bachelor, Master, PhD...
        Schema::create('degree_types', function (Blueprint $table) {
            $this->baseColumns($table);
            // Normal study length, used later by the promotion wizard to detect the final semester.
            $table->unsignedTinyInteger('duration_years')->nullable();
            $table->timestamps();
        });

        Schema::create('shifts', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->timestamps();
        });

        // Batch / generation (ជំនាន់)
        Schema::create('batches', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->unsignedSmallInteger('start_year')->nullable();
            $table->timestamps();
        });

        Schema::create('intakes', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->date('start_date')->nullable();
            $table->timestamps();
        });

        Schema::create('academic_years', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->date('start_date')->nullable();
            $table->date('end_date')->nullable();
            $table->boolean('is_current')->default(false);
            $table->timestamps();
        });

        // GROUP column
        Schema::create('class_groups', function (Blueprint $table) {
            $this->baseColumns($table);
            $table->foreignId('major_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('shift_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('campus_id')->nullable()->constrained('campuses')->nullOnDelete();
            $table->unsignedTinyInteger('year_level')->nullable();
            $table->timestamps();
        });

        // Small editable select lists (Status, semester status, Absent, PAID From ACC...),
        // see config/students.php option_types. Records store the option's `code`.
        Schema::create('lookup_options', function (Blueprint $table) {
            $table->id();
            $table->string('type', 40);
            $table->string('code', 30);
            $table->string('name_en');
            $table->string('name_kh')->nullable();
            $table->boolean('is_active')->default(true);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
            $table->unique(['type', 'code']);
            $table->unique(['type', 'name_en']);
            $table->index(['type', 'is_active']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('lookup_options');
        Schema::dropIfExists('class_groups');
        Schema::dropIfExists('academic_years');
        Schema::dropIfExists('intakes');
        Schema::dropIfExists('batches');
        Schema::dropIfExists('shifts');
        Schema::dropIfExists('degree_types');
        Schema::dropIfExists('majors');
        Schema::dropIfExists('faculties');
        Schema::dropIfExists('campuses');
    }
};
