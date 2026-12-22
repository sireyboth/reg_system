<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * ID card portal sign-ins: how many times the student ID signed in (limited by
 * students.portal_sign_in_limit; an admin resets it), and the hash of the current session key, so a page
 * refresh continues the session instead of counting as another sign-in.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->unsignedSmallInteger('portal_sign_ins')->default(0)->after('photo_upload_pass_until');
            $table->string('portal_session_hash', 64)->nullable()->after('portal_sign_ins');
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn(['portal_sign_ins', 'portal_session_hash']);
        });
    }
};
