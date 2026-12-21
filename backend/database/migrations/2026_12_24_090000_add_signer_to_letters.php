<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Who signs an outgoing letter: the position (President or Vice President, see students.letters.signer_positions)
 * and the name as typed by staff. Both are kept on the letter itself, so a new President later does not change
 * who signed an old letter. Nullable: letters imported from the old sheet have no signer.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->string('signer_position', 40)->nullable()->after('language');
            $table->string('signer_name')->nullable()->after('signer_position');
        });
    }

    public function down(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->dropColumn(['signer_position', 'signer_name']);
        });
    }
};
