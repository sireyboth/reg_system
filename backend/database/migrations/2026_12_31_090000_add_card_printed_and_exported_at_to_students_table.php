<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * When the ID card was printed, and when it was exported as a PDF for the print house. Either one locks
 * the card so it is not made twice, until staff allow it again or the student gets a new photo
 * (App\Services\IdCards\CardOutput). Counted per registration: each has its own card.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->timestamp('card_printed_at')->nullable()->after('card_downloaded_at');
            $table->timestamp('card_exported_at')->nullable()->after('card_printed_at');
        });
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropColumn(['card_printed_at', 'card_exported_at']);
        });
    }
};
