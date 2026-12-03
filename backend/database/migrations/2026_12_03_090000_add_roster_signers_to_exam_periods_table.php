<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /** The three signature blocks under the Roster of Examination Graders (heading, position, name each). */
    public function up(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->json('roster_signers')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('exam_periods', function (Blueprint $table) {
            $table->dropColumn('roster_signers');
        });
    }
};
