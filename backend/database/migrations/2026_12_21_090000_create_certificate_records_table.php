<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Certificate details typed by hand from the school system's request. Deliberately standalone: no foreign key to
 * students, because old batches are not all imported into the student list. student_code is plain text, and batch,
 * major and degree are typed names, not lookup ids.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('certificate_records', function (Blueprint $table) {
            $table->id();
            $table->string('student_code', 30)->nullable()->index();
            $table->string('en_surname', 100)->nullable();
            $table->string('en_given_name', 100)->nullable();
            $table->string('kh_surname', 100)->nullable();
            $table->string('kh_given_name', 100)->nullable();
            $table->string('gender', 1)->nullable();            // M / F
            $table->date('date_of_birth')->nullable();
            $table->string('nationality', 60)->nullable();
            $table->string('place_of_birth_en')->nullable();
            $table->string('place_of_birth_kh')->nullable();
            $table->text('current_address_en')->nullable();
            $table->text('current_address_kh')->nullable();
            $table->string('batch', 60)->nullable();
            $table->string('major', 150)->nullable();
            $table->string('degree', 100)->nullable();
            $table->string('academic_year', 20)->nullable();    // e.g. 2022-2026
            $table->text('note')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->softDeletes();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('certificate_records');
    }
};
