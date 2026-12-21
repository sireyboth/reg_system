<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The activity log becomes the system-wide audit log (Administration > Audit Log).
 *
 * - ip_address: where a sign-in or change came from (null for console commands and older rows).
 * - causer_name: the user's name, written when that user account is deleted. causer_id is set to
 *   null on delete (nullOnDelete), and without this the log would forget who made each change.
 * - Indexes for the page's filters: newest first, by user, by record type.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->string('ip_address', 45)->nullable()->after('causer_id');
            $table->string('causer_name')->nullable()->after('causer_id');
            $table->index('created_at');
            $table->index(['causer_id', 'created_at']);
            $table->index('record_type');
        });
        // Rows of users deleted before this migration already lost their causer; nothing to backfill.
    }

    public function down(): void
    {
        Schema::table('activity_logs', function (Blueprint $table) {
            $table->dropIndex(['created_at']);
            $table->dropIndex(['causer_id', 'created_at']);
            $table->dropIndex(['record_type']);
            $table->dropColumn(['ip_address', 'causer_name']);
        });
    }
};
