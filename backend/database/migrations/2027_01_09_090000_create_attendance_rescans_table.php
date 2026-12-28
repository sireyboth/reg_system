<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** The lecturer or the office lets one student scan one more time (internet problem, lost browser, other phone). */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_rescans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_session_id')->constrained()->cascadeOnDelete();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('period');
            $table->foreignId('allowed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('used_at')->nullable(); // null = the student may still scan
            $table->timestamps();
            $table->unique(['attendance_session_id', 'student_id', 'period'], 'attendance_rescans_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_rescans');
    }
};
