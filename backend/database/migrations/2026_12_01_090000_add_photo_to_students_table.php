<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            // Path on the "public" disk of the ID card photo. Shared by every registration row of the same student ID.
            $table->string('photo_path')->nullable()->after('student_code');
            $table->timestamp('photo_uploaded_at')->nullable()->after('photo_path');
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn(['photo_path', 'photo_uploaded_at']);
        });
    }
};
