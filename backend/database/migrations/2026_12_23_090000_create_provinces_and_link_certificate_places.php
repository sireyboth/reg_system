<?php

use App\Models\Province;
use App\Services\Certificates\ProvinceMatcher;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Place of birth and current address become a choice from the Provinces list (or typed "Other" text for places
 * outside Cambodia). The old typed columns stay, untouched, so what staff typed before is never lost: records the
 * matcher cannot place show it as "Was: ..." until staff choose a province or Other.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::create('provinces', function (Blueprint $table) {
            $table->id();
            $table->string('code', 30)->nullable()->unique();
            $table->string('name_en');
            $table->string('name_kh')->nullable();          // the bare name; the prefix is added when displayed
            $table->string('kind', 10)->default('province'); // capital / province
            $table->boolean('is_active')->default(true);
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();
        });

        foreach (config('students.provinces') as $order => $row) {
            Province::create([...$row, 'sort_order' => $order]);
        }

        Schema::table('certificate_records', function (Blueprint $table) {
            // Restrict: a province that records point to cannot be deleted (mark it inactive instead).
            $table->foreignId('place_of_birth_province_id')->nullable()->constrained('provinces')->restrictOnDelete();
            $table->string('place_of_birth_other_en')->nullable();
            $table->string('place_of_birth_other_kh')->nullable();
            $table->foreignId('current_address_province_id')->nullable()->constrained('provinces')->restrictOnDelete();
            $table->string('current_address_other_en')->nullable();
            $table->string('current_address_other_kh')->nullable();
        });

        (new ProvinceMatcher)->linkRecords();
    }

    public function down(): void
    {
        Schema::table('certificate_records', function (Blueprint $table) {
            $table->dropConstrainedForeignId('place_of_birth_province_id');
            $table->dropConstrainedForeignId('current_address_province_id');
            $table->dropColumn(['place_of_birth_other_en', 'place_of_birth_other_kh', 'current_address_other_en', 'current_address_other_kh']);
        });
        Schema::dropIfExists('provinces');
    }
};
