<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Digital Docs > Contract: the student contract (កិច្ចសន្យានិស្សិត) staff fill in for a student and print.
 * One contract per student ID; a second one is only made as a "special case" with a written reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('student_contracts', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 20)->nullable()->unique();      // CT-2026-00012, set right after insert
            // The registration (ID + Major + Batch) the contract was made from.
            $table->foreignId('student_id')->constrained()->restrictOnDelete();
            $table->foreignId('academic_year_id')->constrained()->restrictOnDelete();
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            $table->string('phone', 30);
            $table->date('contract_date');                               // "រាជធានីភ្នំពេញ, ថ្ងៃទី…" and the approval stamp
            $table->text('acknowledgement');                             // ខ្ញុំបាទ /នាងខ្ញុំ ទទួលស្គាល់ថា
            $table->text('promise');                                     // ខ្ញុំបាទ /នាងខ្ញុំ សន្យា និងយល់ព្រម
            // Who the student was when the contract was made (names, major, batch, campus...). A signed
            // paper must print the same later, even after the student record is corrected.
            $table->json('snapshot');
            $table->string('attachment_path')->nullable();               // score record (optional)
            $table->string('attachment_name')->nullable();
            $table->string('attachment_mime', 100)->nullable();
            $table->unsignedInteger('attachment_size')->nullable();
            $table->boolean('is_special')->default(false);              // a second contract for the same student ID
            $table->text('special_reason')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['student_id']);
            $table->index(['contract_date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('student_contracts');
    }
};
