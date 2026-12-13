<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Room of each class in the "Students by class" report: one major (and student group) of one batch at one
 * campus in one shift. Majors given the same room in the same campus, batch and shift are one combined
 * class, so the registrar sets up combined classes just by typing the same room number.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('class_rooms', function (Blueprint $table) {
            $table->id();
            $table->unsignedBigInteger('campus_id')->nullable();
            $table->unsignedBigInteger('batch_id')->nullable();
            $table->unsignedBigInteger('shift_id');
            $table->unsignedBigInteger('major_id');
            $table->unsignedBigInteger('class_group_id')->nullable();
            $table->string('room', 20);
            $table->timestamps();
            $table->unique(['campus_id', 'batch_id', 'shift_id', 'major_id', 'class_group_id'], 'class_rooms_slot_unique');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('class_rooms');
    }
};
