<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('attendance_classes', function (Blueprint $table) {
            // true: the list follows the main student list (ClassRoster). false: the office picks every student.
            $table->boolean('auto_fill')->default(true);
        });
    }

    public function down(): void
    {
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->dropColumn('auto_fill'));
    }
};
