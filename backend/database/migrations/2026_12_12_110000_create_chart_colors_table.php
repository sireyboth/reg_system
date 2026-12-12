<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Colours admins pick for the report charts: per faculty, per major, per shift, and per major within one
 * shift (subject_type major + shift_id). Anything without a colour uses the default palette.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('chart_colors', function (Blueprint $table) {
            $table->id();
            $table->string('subject_type', 20);          // faculty / major / shift
            $table->unsignedBigInteger('subject_id');
            $table->unsignedBigInteger('shift_id')->nullable(); // only with major: that major's bar in one shift chart
            $table->char('color', 7);                    // #rrggbb
            $table->timestamps();
            $table->index(['subject_type', 'subject_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('chart_colors');
    }
};
