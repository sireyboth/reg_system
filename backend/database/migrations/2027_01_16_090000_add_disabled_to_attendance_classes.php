<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** A disabled class keeps its list, marks and scores but takes no attendance until it is enabled again. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->timestamp('disabled_at')->nullable());
    }

    public function down(): void
    {
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->dropColumn('disabled_at'));
    }
};
