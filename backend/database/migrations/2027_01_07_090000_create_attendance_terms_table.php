<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The academic calendar: when each semester starts and ends. Set by the office; classes take their dates from it. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_terms', function (Blueprint $table) {
            $table->id();
            $table->foreignId('academic_year_id')->constrained('academic_years')->restrictOnDelete();
            $table->unsignedTinyInteger('semester');
            // 0 = every year level. Not NULL, because a unique index lets NULL in twice.
            $table->unsignedTinyInteger('year_level')->default(0);
            $table->date('starts_on');
            $table->date('ends_on');
            $table->date('makeup_starts_on')->nullable();
            $table->date('makeup_ends_on')->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['academic_year_id', 'semester', 'year_level']);
        });

        Schema::table('attendance_classes', function (Blueprint $table) {
            // Set while the class uses the dates of the calendar; empty when the office typed other dates.
            $table->foreignId('attendance_term_id')->nullable()->constrained('attendance_terms')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->dropConstrainedForeignId('attendance_term_id'));
        Schema::dropIfExists('attendance_terms');
    }
};
