<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Letters about a person now link to a certificate record (the one place the details are typed). student_id stays,
 * nullable, for letters taken before this change; `letters:link-certificate-records` links those by Student ID.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->foreignId('certificate_record_id')->nullable()->constrained('certificate_records')->restrictOnDelete();
            $table->index(['certificate_record_id', 'letter_type']);
        });
    }

    public function down(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->dropIndex(['certificate_record_id', 'letter_type']);
            $table->dropConstrainedForeignId('certificate_record_id');
        });
    }
};
