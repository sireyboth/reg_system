<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 *  - attendance_blocked_scans: an Unpaid student scanned the QR code. Kept apart from attendance_records, so it
 *    never counts in a score; only the office sees it (a red P).
 *  - attendance_manual_unlocks: the office lets the lecturer mark a day whose QR code was never shown, with the
 *    lecturer's reason.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('attendance_blocked_scans', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_session_id')->constrained()->cascadeOnDelete();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('period');
            $table->timestamp('created_at')->nullable();
            // Named by hand: MySQL allows 64 characters.
            $table->unique(['attendance_session_id', 'student_id', 'period'], 'attendance_blocked_scans_unique');
        });

        Schema::create('attendance_manual_unlocks', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_class_id')->constrained()->cascadeOnDelete();
            $table->date('date');
            $table->string('reason', 255);
            $table->foreignId('allowed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['attendance_class_id', 'date'], 'attendance_manual_unlocks_day');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_blocked_scans');
        Schema::dropIfExists('attendance_manual_unlocks');
    }
};
