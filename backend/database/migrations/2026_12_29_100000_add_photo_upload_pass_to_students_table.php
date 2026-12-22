<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A special upload pass an admin gives one student (e.g. they missed the collection period or must fix
 * a wrong photo now): until this time the student may upload one photo even when uploads are closed,
 * outside the dates or during their 24-hour wait. Used up by that upload.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->timestamp('photo_upload_pass_until')->nullable()->after('card_downloaded_at');
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn('photo_upload_pass_until');
        });
    }
};
