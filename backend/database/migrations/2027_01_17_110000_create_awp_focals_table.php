<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        // One focal person per unit. The same account can be focal of several units (cross unit);
        // without an account only the name is shown and nobody gets editing rights from it.
        Schema::create('awp_focals', function (Blueprint $table) {
            $table->id();
            $table->unsignedTinyInteger('unit')->unique();
            $table->foreignId('user_id')->nullable()->constrained()->nullOnDelete();
            $table->string('name', 150);
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('awp_focals');
    }
};
