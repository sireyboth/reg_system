<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Exam rooms belong to one campus, so one campus's rooms are never offered on another campus's
 * schedule. Room numbers only need to be unique inside a campus (two campuses can both have "A101").
 *
 * Existing rooms are given the campus of the exam periods that used them. A room never used is given
 * the only campus when there is just one; otherwise it stays without a campus until someone picks one
 * in Exam Setup (it is not offered to any campus's schedule until then).
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('exam_rooms', function (Blueprint $table) {
            $table->foreignId('campus_id')->nullable()->after('id')->constrained()->restrictOnDelete();
        });

        $onlyCampus = DB::table('campuses')->count() === 1 ? DB::table('campuses')->value('id') : null;
        foreach (DB::table('exam_rooms')->pluck('id') as $roomId) {
            // The campus whose periods used this room the most.
            $campusId = DB::table('exam_sections')
                ->join('exam_periods', 'exam_periods.id', '=', 'exam_sections.exam_period_id')
                ->where('exam_sections.exam_room_id', $roomId)
                ->whereNotNull('exam_periods.campus_id')
                ->groupBy('exam_periods.campus_id')
                ->orderByRaw('count(*) desc')
                ->value('exam_periods.campus_id') ?? $onlyCampus;

            if ($campusId) {
                DB::table('exam_rooms')->where('id', $roomId)->update(['campus_id' => $campusId]);
            }
        }

        Schema::table('exam_rooms', function (Blueprint $table) {
            $table->dropUnique(['code']);
            $table->unique(['campus_id', 'code']);
        });
    }

    public function down(): void
    {
        Schema::table('exam_rooms', function (Blueprint $table) {
            $table->dropUnique(['campus_id', 'code']);
            $table->dropConstrainedForeignId('campus_id');
            $table->unique('code');
        });
    }
};
