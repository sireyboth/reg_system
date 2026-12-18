<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Retake lines imported from Excel carry the sheet's whole note (the subject names are only written
 * there, e.g. "Retake sub, Principle Management Y1S1"), and some notes run past 500 characters.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('student_retakes', function (Blueprint $table) {
            $table->text('note')->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('student_retakes', function (Blueprint $table) {
            $table->string('note', 500)->nullable()->change();
        });
    }
};
