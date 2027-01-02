<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * The Year 1 payment board as it stood on each day, so the office can look back. The figures of a past
 * day cannot be worked out again later: statuses change and records are added afterwards.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('year_one_records', function (Blueprint $table) {
            $table->id();
            $table->date('date');
            $table->foreignId('batch_id')->constrained()->cascadeOnDelete();
            $table->json('data');
            $table->timestamps();

            $table->unique(['batch_id', 'date']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('year_one_records');
    }
};
