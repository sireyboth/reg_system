<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** History of what the office sent to parents on Telegram: a report card, or one class's attendance. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('parent_sends', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            // Set for one class's attendance; null for a semester's report card.
            $table->foreignId('attendance_class_id')->nullable()->constrained()->nullOnDelete();
            $table->string('kind', 12); // report, attendance
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            $table->string('sent_to', 40);
            $table->foreignId('sent_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('created_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('parent_sends');
    }
};
