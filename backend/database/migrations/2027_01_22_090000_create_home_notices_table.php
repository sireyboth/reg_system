<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Short notices from the office, shown on the students' start page (/home) from one day to another. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('home_notices', function (Blueprint $table) {
            $table->id();
            // Khmer is what students see first; without English the Khmer text shows in both languages.
            $table->string('title_km', 120);
            $table->string('title_en', 120)->nullable();
            $table->string('body_km', 500);
            $table->string('body_en', 500)->nullable();
            // Both days included. The last day is required, so an old notice can never stay on the page.
            $table->date('starts_on');
            $table->date('ends_on');
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['ends_on', 'starts_on']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('home_notices');
    }
};
