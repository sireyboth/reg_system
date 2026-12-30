<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // The account of the person in charge, who is warned about the activity. `person` keeps the printed name.
        Schema::table('awp_activities', fn (Blueprint $table) => $table->foreignId('person_user_id')->nullable()->after('person')->constrained('users')->nullOnDelete());
    }

    public function down(): void
    {
        Schema::table('awp_activities', fn (Blueprint $table) => $table->dropConstrainedForeignId('person_user_id'));
    }
};
