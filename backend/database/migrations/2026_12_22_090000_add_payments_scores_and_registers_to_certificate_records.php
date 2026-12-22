<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The Certificates page becomes the one place a certificate's data is typed: payments per semester, scores per
 * semester and the two registers (គល់បញ្ជី), next to the details added earlier. paid_through and scored_through are
 * never stored: they are calculated from these values (see App\Services\Certificates).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('certificate_records', function (Blueprint $table) {
            $table->json('paid_semesters')->nullable();                 // ticked semester numbers, e.g. [1,2,4]
            $table->boolean('in_register_in')->default(false);          // គល់បញ្ជីចូល
            $table->boolean('in_register_out')->default(false);         // គល់បញ្ជីចេញ (of this record's degree)
        });

        // One row per subject attempt. A retake is a NEW row whose retake_of_id points at the attempt it replaces;
        // it shares that attempt's semester and position, so the transcript shows only the latest grade in the
        // original slot. The newest attempt of a slot (the one nothing points at) is the only one that counts.
        Schema::create('certificate_subject_results', function (Blueprint $table) {
            $table->id();
            $table->foreignId('certificate_record_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('semester_no');                 // 1..8
            $table->unsignedSmallInteger('position')->default(0);       // print order inside the semester
            $table->string('code', 30)->nullable();
            $table->string('title');
            $table->decimal('credits', 4, 1)->default(3);
            $table->decimal('score', 5, 2)->nullable();                 // 0-100, or null when a special code is used
            $table->string('special_code', 4)->nullable();              // IP WP W WF I AUD S U R TR
            $table->string('letter', 4)->nullable();                    // calculated, never typed
            $table->decimal('grade_point', 3, 2)->nullable();           // calculated; null for special codes
            $table->boolean('is_special')->default(false);              // internship / thesis / report / practicum (Y4 only)
            $table->foreignId('retake_of_id')->nullable()->constrained('certificate_subject_results')->restrictOnDelete();
            $table->timestamps();

            $table->index(['certificate_record_id', 'semester_no', 'position'], 'cert_results_slot_index');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('certificate_subject_results');
        Schema::table('certificate_records', fn (Blueprint $table) => $table->dropColumn(['paid_semesters', 'in_register_in', 'in_register_out']));
    }
};
