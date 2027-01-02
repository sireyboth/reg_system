<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Campus transfers: a student who leaves one campus of the school for another. The student keeps one
 * registration (ID + Major + Batch) that holds only today's campus, so each move is kept here: it is the
 * campus history, and what lets the old campus count the student as Move Out.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('campus_transfers', function (Blueprint $table) {
            $table->id();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->foreignId('from_campus_id')->constrained('campuses')->restrictOnDelete();
            $table->foreignId('to_campus_id')->constrained('campuses')->restrictOnDelete();
            $table->foreignId('from_shift_id')->nullable()->constrained('shifts')->restrictOnDelete();
            $table->foreignId('to_shift_id')->nullable()->constrained('shifts')->restrictOnDelete();
            $table->foreignId('from_class_group_id')->nullable()->constrained('class_groups')->nullOnDelete();
            $table->foreignId('to_class_group_id')->nullable()->constrained('class_groups')->nullOnDelete();
            // The semester the student moved in, and its status before and after (put back by "Undo").
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            $table->string('from_status', 30);
            $table->string('to_status', 30);
            $table->date('moved_on');
            $table->string('reason', 500);
            // Class lists of the new campus this transfer put the student on.
            $table->json('joined_class_ids')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();

            $table->index(['from_campus_id', 'moved_on']);
            $table->index(['to_campus_id', 'moved_on']);
        });

        Schema::table('attendance_class_students', function (Blueprint $table) {
            // Set with left_on when the student left the class by moving campus: the report card keeps showing it.
            $table->foreignId('campus_transfer_id')->nullable()->constrained('campus_transfers')->nullOnDelete();
        });

        Schema::table('student_snapshot_rows', function (Blueprint $table) {
            // Filled in only on the extra "Move Out" line of a campus the student left: where they are now.
            // No foreign key: a saved month never changes.
            $table->unsignedBigInteger('moved_to_campus_id')->nullable();
        });
    }

    public function down(): void
    {
        // Without the column these lines would count the student twice.
        DB::table('student_snapshot_rows')->whereNotNull('moved_to_campus_id')->delete();
        Schema::table('student_snapshot_rows', fn (Blueprint $table) => $table->dropColumn('moved_to_campus_id'));
        Schema::table('attendance_class_students', fn (Blueprint $table) => $table->dropConstrainedForeignId('campus_transfer_id'));
        Schema::dropIfExists('campus_transfers');
    }
};
