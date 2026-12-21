<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Years a student completed at another institution before transferring in: {"1": "Asia HRDI", "2": "Asia HRDI"}
 * (key = academic year 1-4). A transferred year has no scores here; the transcript prints one "Transfer from ..."
 * block for it and counts nothing from it in the totals.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('certificate_records', function (Blueprint $table) {
            $table->json('transferred_from')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('certificate_records', fn (Blueprint $table) => $table->dropColumn('transferred_from'));
    }
};
