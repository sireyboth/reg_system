<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Lecturer payment (exam step 08): a lecturer is paid per graded paper (students marked Present or Delay).
     * The period holds the default price per paper in US dollars; a subject + lecturer may have its own price
     * and a note. Signers are the four blocks under the printed list, like the roster's.
     */
    public function up(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->decimal('lecturer_pay_price', 8, 2)->nullable();
            $table->json('lecturer_pay_signers')->nullable();
        });

        Schema::create('exam_lecturer_pay_rates', function (Blueprint $table) {
            $table->id();
            $table->foreignId('exam_period_id')->constrained()->cascadeOnDelete();
            $table->foreignId('exam_subject_id')->constrained()->cascadeOnDelete();
            $table->foreignId('lecturer_id')->constrained()->cascadeOnDelete();
            $table->decimal('price', 8, 2)->nullable(); // null = use the period's price
            $table->string('note')->nullable();          // printed in the ផ្សេងៗ column
            $table->timestamps();
            $table->unique(['exam_period_id', 'exam_subject_id', 'lecturer_id'], 'exam_lecturer_pay_rates_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('exam_lecturer_pay_rates');
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->dropColumn(['lecturer_pay_price', 'lecturer_pay_signers']);
        });
    }
};
