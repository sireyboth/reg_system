<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Provisional Certificate (App\Services\Letters\ProvisionalBuilder):
 *  - certificate_records.exam_date: the date of the student's comprehensive exam, printed as "Date of comprehensive exam".
 *    Optional on the record; the print page asks for it if it is empty.
 *  - letters.snap_provisional: what the paper says (degree, Khmer major, lunar date, exam date, signer...), saved on the
 *    first print so a later edit of the record cannot change an issued certificate. Null until first printed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('certificate_records', fn (Blueprint $table) => $table->date('exam_date')->nullable());
        Schema::table('letters', fn (Blueprint $table) => $table->json('snap_provisional')->nullable());
    }

    public function down(): void
    {
        Schema::table('letters', fn (Blueprint $table) => $table->dropColumn('snap_provisional'));
        Schema::table('certificate_records', fn (Blueprint $table) => $table->dropColumn('exam_date'));
    }
};
