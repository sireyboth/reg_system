<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When the student ID last signed in to the ID card portal: the sign-in count starts again
 * students.portal_sign_in_reset_hours later (PortalSignIns). Sign-ins from before this column have no time and
 * count as over, so students blocked at that moment can sign in again.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->timestamp('portal_last_sign_in_at')->nullable()->after('portal_sign_ins');
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn('portal_last_sign_in_at');
        });
    }
};
