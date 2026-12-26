<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** Students get their own password (empty = still the default one) and a lock after wrong tries. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('student_portal_accounts', function (Blueprint $table) {
            $table->string('password')->nullable();
            $table->unsignedTinyInteger('failed_sign_ins')->default(0);
            $table->timestamp('locked_at')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('student_portal_accounts', fn (Blueprint $table) => $table->dropColumn(['password', 'failed_sign_ins', 'locked_at']));
    }
};
