<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::create('awp_activities', function (Blueprint $table) {
            $table->id();
            $table->unsignedSmallInteger('year');
            $table->unsignedTinyInteger('unit');
            $table->string('wbs', 30);
            $table->string('name', 500);
            $table->string('expense', 100)->nullable();
            $table->string('person', 150)->nullable();
            $table->string('priority', 10)->nullable();
            $table->string('status', 20)->default('not_started');
            $table->date('start_date')->nullable();
            $table->unsignedSmallInteger('duration_days')->nullable();
            $table->date('due_date')->nullable(); // start + duration, stored to query what is due
            $table->date('finalized_on')->nullable();
            $table->string('concern_note', 1000)->nullable();
            $table->timestamps();

            $table->unique(['year', 'wbs']);
            $table->index(['year', 'unit']);
            $table->index('due_date');
        });

        // The one unit whose part of the plan a user may edit.
        Schema::table('users', function (Blueprint $table) {
            $table->unsignedTinyInteger('awp_unit')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn('awp_unit'));
        Schema::dropIfExists('awp_activities');
    }
};
