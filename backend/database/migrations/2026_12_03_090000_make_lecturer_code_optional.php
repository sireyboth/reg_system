<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Lecturers created from an exam import only have a name, so the lecturer ID becomes optional.
 * It is still unique when given, and the roster shows it blank until it is filled in.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('lecturers', function (Blueprint $table) {
            $table->string('code', 30)->nullable()->change();
        });
    }

    public function down(): void
    {
        Schema::table('lecturers', function (Blueprint $table) {
            $table->string('code', 30)->nullable(false)->change();
        });
    }
};
