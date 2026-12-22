<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Digital Docs: requests students send online (Drop Out, Long Leave) and the per-student sign-in
 * they use to send them.
 */
return new class extends Migration
{
    public function up(): void
    {
        // One row per student ID that has signed in (not per registration: a student in two majors signs
        // in once). Holds the sign-in tokens. No password here: every student uses the shared default
        // password (config students.docs_default_password).
        Schema::create('student_portal_accounts', function (Blueprint $table) {
            $table->id();
            $table->string('student_code', 30)->unique();   // stored lower-case, trimmed
            $table->timestamp('last_login_at')->nullable();
            $table->timestamps();
        });

        Schema::create('student_requests', function (Blueprint $table) {
            $table->id();
            $table->string('reference', 20)->nullable()->unique();   // DO-2026-00012, set right after insert
            $table->string('public_token', 40)->unique();             // QR code link, cannot be guessed
            $table->string('type', 20);                               // StudentRequest::TYPES
            // The registration (ID + Major + Batch) the request is about.
            $table->foreignId('student_id')->constrained()->restrictOnDelete();
            $table->foreignId('portal_account_id')->nullable()->constrained('student_portal_accounts')->nullOnDelete();
            $table->string('phone', 30);                              // as the student typed it on the form
            $table->date('request_date');
            $table->date('return_date')->nullable();                  // Long Leave only: when the student comes back
            $table->text('reason');
            $table->string('attachment_path');
            $table->string('attachment_name');
            $table->string('attachment_mime', 100);
            $table->unsignedInteger('attachment_size');
            $table->timestamp('acknowledged_at');                     // the "I understand…" tick
            $table->string('status', 20)->default('pending');         // pending | approved | rejected
            $table->string('decided_by_name', 100)->nullable();       // typed by staff: who approved / rejected
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();  // the signed-in user who clicked
            $table->timestamp('decided_at')->nullable();
            $table->text('decision_note')->nullable();
            $table->timestamps();

            $table->index(['type', 'status']);
            $table->index(['student_id', 'type', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('student_requests');
        Schema::dropIfExists('student_portal_accounts');
    }
};
