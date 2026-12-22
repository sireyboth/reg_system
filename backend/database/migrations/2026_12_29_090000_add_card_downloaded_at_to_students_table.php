<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When the student downloaded their ID card from the portal. A student may download the card once per
 * photo: a new photo (theirs or staff's) clears it, so the card with the new photo can be downloaded.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->timestamp('card_downloaded_at')->nullable()->after('photo_uploaded_at');
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn('card_downloaded_at');
        });
    }
};
