<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/** People who have written to the office's Telegram bot: a bot can only send to them. */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('telegram_contacts', function (Blueprint $table) {
            $table->id();
            $table->bigInteger('chat_id')->unique();
            // Both lower-cased / local form, to match what the office types on the student record.
            $table->string('username', 40)->nullable()->index();
            $table->string('phone', 24)->nullable()->index();
            $table->string('name', 120)->nullable();
            $table->timestamps();
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('telegram_contacts');
    }
};
