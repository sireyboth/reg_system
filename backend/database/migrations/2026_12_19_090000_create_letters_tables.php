<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Outgoing Letters register (លិខិតចុះលេខ): replaces the Registrar's Google Sheet.
 *
 * Letters are never deleted: a cancelled letter keeps its number forever, so there is no soft delete
 * and no delete route. letter_counters holds the last number taken for each year; it is the row that
 * is locked when a number is taken.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('letter_counters', function (Blueprint $table) {
            $table->unsignedSmallInteger('year')->primary();
            $table->unsignedInteger('last_number')->default(0);
            $table->timestamps();
        });

        Schema::create('letters', function (Blueprint $table) {
            $table->id();
            $table->unsignedSmallInteger('year');
            $table->unsignedInteger('number');
            $table->string('letter_type', 40)->nullable();      // lookup_options code, type letter_type (blank only on old imported rows)
            $table->string('copy_of_type', 40)->nullable();     // when letter_type is "copy"
            $table->foreignId('student_id')->nullable()->constrained()->restrictOnDelete();
            $table->string('recipient')->nullable();            // letters not about a student (or an unmatched name from the old sheet)
            $table->string('subject')->nullable();
            $table->boolean('urgent')->default(false);
            $table->string('language', 10)->nullable();         // english / khmer
            $table->foreignId('campus_id')->nullable()->constrained('campuses')->restrictOnDelete();
            $table->text('note')->nullable();
            $table->string('status', 20)->default('in_progress'); // in_progress / done / cancelled
            $table->string('cancel_reason')->nullable();
            $table->timestamp('cancelled_at')->nullable();
            $table->date('issue_date')->nullable();
            $table->date('printed_at')->nullable();             // "Print List" column of the old sheet

            // Student details typed in the old sheet when the ID matched no student record.
            $table->string('legacy_sex', 10)->nullable();
            $table->string('legacy_student_code', 30)->nullable();
            $table->string('legacy_batch', 60)->nullable();
            $table->string('legacy_major', 150)->nullable();
            $table->string('legacy_major_kh', 150)->nullable();
            $table->string('legacy_faculty', 150)->nullable();
            $table->string('legacy_phone', 40)->nullable();

            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->unique(['year', 'number']);
            $table->index('student_id');
            $table->index('status');
            $table->index('letter_type');
            $table->index('campus_id');
            $table->index('created_at');
        });

        // New Academic Setup list: ships with its first values (the seeder only runs on fresh databases).
        $types = [
            ['transcript', 'Transcript', 'ព្រឹត្តិប័ត្រពិន្ទុ'],
            ['status_certification', 'Status Certification', 'លិខិតបញ្ជាក់ស្ថានភាព'],
            ['foundation', 'Foundation', 'Foundation'],
            ['pro_certificate_aa', 'Pro. Certificate-AA', 'Pro. Certificate-AA'],
            ['pro_certificate_ba', 'Pro. Certificate-BA', 'Pro. Certificate-BA'],
            ['original_certificate', 'Original Certificate', 'វិញ្ញាបនបត្រដើម'],
            ['copy', 'Copy', 'ច្បាប់ចម្លង'],
        ];
        foreach ($types as $order => [$code, $en, $kh]) {
            DB::table('lookup_options')->insertOrIgnore([
                'type' => 'letter_type', 'code' => $code, 'name_en' => $en, 'name_kh' => $kh,
                'is_active' => true, 'sort_order' => $order, 'created_at' => now(), 'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        DB::table('lookup_options')->where('type', 'letter_type')->delete();
        Schema::dropIfExists('letters');
        Schema::dropIfExists('letter_counters');
    }
};
