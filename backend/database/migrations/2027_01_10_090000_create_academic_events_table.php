<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * The full academic calendar (every date of every batch), and the semester dates made from it:
 * attendance_terms can now belong to one batch, its weekday or weekend students, and one intake.
 * Rows with batch_id 0 are the old ones, for every batch.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('academic_events', function (Blueprint $table) {
            $table->id();
            $table->foreignId('batch_id')->constrained('batches')->restrictOnDelete();
            $table->unsignedTinyInteger('year_level')->default(0); // 0 = before year 1 (scholarship exam)
            $table->unsignedTinyInteger('semester')->default(0);
            $table->string('study', 10)->default('');              // weekday, weekend, or '' = both
            $table->unsignedTinyInteger('intake')->default(0);     // 0 = the batch has one intake
            $table->string('kind', 20);
            $table->string('phase', 5)->default('');               // start, end, or ''
            $table->unsignedTinyInteger('sitting')->default(0);    // exam S1 / S2
            $table->string('title', 200);                          // as written in the registrar's calendar
            $table->date('date');
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['batch_id', 'year_level', 'semester'], 'academic_events_term');
            $table->index('date');
        });

        Schema::table('attendance_terms', function (Blueprint $table) {
            $table->unsignedBigInteger('batch_id')->default(0);
            $table->string('study', 10)->default('');
            $table->unsignedTinyInteger('intake')->default(0);
            // The new index first: MySQL will not drop the only index a foreign key can use.
            $table->unique(['academic_year_id', 'semester', 'year_level', 'batch_id', 'study', 'intake'], 'attendance_terms_group_unique');
        });
        Schema::table('attendance_terms', function (Blueprint $table) {
            $table->dropUnique(['academic_year_id', 'semester', 'year_level']);
            // A batch's semester may start in a year that is not in Academic Setup yet.
            $table->unsignedBigInteger('academic_year_id')->nullable()->change();
        });
    }

    public function down(): void
    {
        // Batch dates cannot fit the old one-row-per-semester index. Classes keep their own copy of the dates.
        DB::table('attendance_terms')->where('batch_id', '>', 0)->delete();
        Schema::table('attendance_terms', function (Blueprint $table) {
            $table->unique(['academic_year_id', 'semester', 'year_level']);
        });
        Schema::table('attendance_terms', function (Blueprint $table) {
            $table->dropUnique('attendance_terms_group_unique');
            $table->dropColumn(['batch_id', 'study', 'intake']);
        });
        Schema::dropIfExists('academic_events');
    }
};
