<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A student refused in one session of a day, for the lecturer to enable. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_scan_blocks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_session_id')->constrained()->cascadeOnDelete();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('period');
            $table->string('reason', 20)->nullable(); // other_phone, other_id
            $table->timestamp('guest_at')->nullable(); // checked in from another student's phone
            $table->timestamps();
            $table->unique(['attendance_session_id', 'student_id', 'period'], 'attendance_scan_blocks_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_scan_blocks');
    }
};
