<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Campus-scoped access: a user with campuses ticked sees and edits only those campuses; a user with none
 * ticked sees every campus. Exam periods belong to one campus (nullable for periods made before this).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('campus_user', function (Blueprint $table) {
            $table->foreignId('campus_id')->constrained()->cascadeOnDelete();
            $table->foreignId('user_id')->constrained()->cascadeOnDelete();
            $table->primary(['campus_id', 'user_id']);
        });

        Schema::table('exam_periods', function (Blueprint $table) {
            $table->foreignId('campus_id')->nullable()->after('id')->constrained()->restrictOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->dropConstrainedForeignId('campus_id');
        });
        Schema::dropIfExists('campus_user');
    }
};
