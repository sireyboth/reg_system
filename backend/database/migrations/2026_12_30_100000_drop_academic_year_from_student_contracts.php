<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Digital Docs does not use the academic year (project owner, 2026-12-24): contracts only keep the
 * student's year and semester. The years recorded on earlier contracts are deleted with the column.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('student_contracts', function (Blueprint $table) {
            $table->dropConstrainedForeignId('academic_year_id');
        });
    }

    public function down(): void
    {
        // Optional, because the deleted years cannot be brought back.
        Schema::table('student_contracts', function (Blueprint $table) {
            $table->foreignId('academic_year_id')->nullable()->after('student_id')->constrained()->restrictOnDelete();
        });
    }
};
