<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Colours by student count for the report charts: a bar with at least min_students (and fewer than the
 * next band's min) takes this band's colour. Admins use it to spot classes small enough to combine.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('chart_count_bands', function (Blueprint $table) {
            $table->id();
            $table->unsignedInteger('min_students')->unique();
            $table->char('color', 7);                // #rrggbb
            $table->string('label', 60)->nullable(); // e.g. "Too few: combine"
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('chart_count_bands');
    }
};
