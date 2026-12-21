<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Status Certification letters (App\Services\Letters\StatusBuilder):
 *  - status_year: the year level (1..program length) the certificate is for, chosen in Take number.
 *  - signer_name_kh: the signer's Khmer name, printed under "សាកលវិទ្យាធិការ". Kept on the letter like signer_name.
 *  - snap_status: what the paper says (year, semester, academic year, degree, lunar date...), saved on the first print
 *    so a later edit of the record cannot change an issued certificate. Null until first printed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->unsignedTinyInteger('status_year')->nullable();
            $table->string('signer_name_kh')->nullable();
            $table->json('snap_status')->nullable();
        });
    }

    public function down(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->dropColumn(['status_year', 'signer_name_kh', 'snap_status']);
        });
    }
};
