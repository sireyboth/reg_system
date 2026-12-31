<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * A campus transfer in two steps: the old campus moves the student out, and the new campus registers them
 * when they come. Between the two the student is waiting.
 *
 * While waiting, to_campus_id is the campus the student said and to_status is campus_move_out. year_level and
 * semester stay the semester the student left.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('campus_transfers', function (Blueprint $table) {
            // Null = moved out, not registered at the new campus yet.
            $table->date('registered_on')->nullable()->index();
            $table->foreignId('registered_by')->nullable()->constrained('users')->nullOnDelete();
            // The semester they continue in: the one they left, or a later one if they came back later.
            $table->unsignedTinyInteger('registered_year_level')->nullable();
            $table->unsignedTinyInteger('registered_semester')->nullable();
            // The campus the student first said. Null = moved and registered in one step.
            $table->foreignId('planned_campus_id')->nullable()->constrained('campuses')->restrictOnDelete();
        });

        // Transfers made before the two steps were complete at once.
        DB::table('campus_transfers')->update([
            'registered_on' => DB::raw('moved_on'), 'registered_by' => DB::raw('created_by'),
            'registered_year_level' => DB::raw('year_level'), 'registered_semester' => DB::raw('semester'),
        ]);
    }

    public function down(): void
    {
        // Without the columns a waiting student would read as already moved.
        DB::table('campus_transfers')->whereNull('registered_on')->delete();
        Schema::table('campus_transfers', function (Blueprint $table) {
            $table->dropConstrainedForeignId('registered_by');
            $table->dropConstrainedForeignId('planned_campus_id');
            $table->dropIndex(['registered_on']);
            $table->dropColumn(['registered_on', 'registered_year_level', 'registered_semester']);
        });
    }
};
