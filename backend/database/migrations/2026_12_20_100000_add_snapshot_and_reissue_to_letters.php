<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * A letter keeps a snapshot of the details that were printed on it, so editing the student later never
 * changes an old letter. The old legacy_* columns (typed text of the old sheet) become the snapshot columns,
 * so there is one set of "person" columns, not two. Reissue requests live in their own table so every
 * request, approval and rejection stays on record.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->renameColumn('legacy_sex', 'snap_sex');
            $table->renameColumn('legacy_student_code', 'snap_student_code');
            $table->renameColumn('legacy_batch', 'snap_batch');
            $table->renameColumn('legacy_major', 'snap_major');
            $table->renameColumn('legacy_major_kh', 'snap_major_kh');
            $table->renameColumn('legacy_faculty', 'snap_faculty');
            $table->renameColumn('legacy_phone', 'snap_phone');
        });

        Schema::table('letters', function (Blueprint $table) {
            $table->string('snap_en_surname', 100)->nullable();
            $table->string('snap_en_given_name', 100)->nullable();
            $table->string('snap_kh_surname', 100)->nullable();
            $table->string('snap_kh_given_name', 100)->nullable();
            $table->string('snap_name_kh')->nullable();
            $table->date('snap_date_of_birth')->nullable();
            $table->string('snap_place_of_birth_en')->nullable();
            $table->string('snap_place_of_birth_kh')->nullable();
            $table->text('snap_current_address_en')->nullable();
            $table->text('snap_current_address_kh')->nullable();
            $table->string('snap_academic_year', 20)->nullable();
            $table->string('snap_nationality', 60)->nullable();
            $table->string('snap_degree', 100)->nullable();

            $table->foreignId('replaces_letter_id')->nullable()->constrained('letters')->restrictOnDelete();
            $table->index(['student_id', 'letter_type']);
        });

        Schema::create('letter_reissue_requests', function (Blueprint $table) {
            $table->id();
            $table->foreignId('letter_id')->constrained()->restrictOnDelete();
            $table->string('reason', 30);                       // lost / damaged / mistake
            $table->text('note')->nullable();
            $table->string('status', 20)->default('pending');   // pending / approved / rejected
            $table->foreignId('requested_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('requested_at')->nullable();
            $table->foreignId('decided_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamp('decided_at')->nullable();
            $table->string('rejection_reason')->nullable();
            $table->foreignId('new_letter_id')->nullable()->constrained('letters')->restrictOnDelete();
            $table->timestamps();

            $table->index(['letter_id', 'status']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('letter_reissue_requests');
        Schema::table('letters', function (Blueprint $table) {
            $table->dropConstrainedForeignId('replaces_letter_id');
            $table->dropIndex(['student_id', 'letter_type']);
            $table->dropColumn([
                'snap_en_surname', 'snap_en_given_name', 'snap_kh_surname', 'snap_kh_given_name', 'snap_name_kh', 'snap_date_of_birth',
                'snap_place_of_birth_en', 'snap_place_of_birth_kh', 'snap_current_address_en', 'snap_current_address_kh',
                'snap_academic_year', 'snap_nationality', 'snap_degree',
            ]);
        });
        Schema::table('letters', function (Blueprint $table) {
            foreach (['sex', 'student_code', 'batch', 'major', 'major_kh', 'faculty', 'phone'] as $c) {
                $table->renameColumn("snap_{$c}", "legacy_{$c}");
            }
        });
    }
};
