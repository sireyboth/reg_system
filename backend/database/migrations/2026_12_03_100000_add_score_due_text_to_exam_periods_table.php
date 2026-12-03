<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** Score hand-in deadline printed on the exam packet labels, e.g. "៣១ សីហា ២០២៦ ម៉ោង៖ ១១:០០នាទីព្រឹក". */
    public function up(): void
    {
        Schema::table("exam_periods", function (Blueprint $table) {
            $table->string("score_due_text")->nullable();
        });
    }

    public function down(): void
    {
        Schema::table("exam_periods", function (Blueprint $table) {
            $table->dropColumn("score_due_text");
        });
    }
};