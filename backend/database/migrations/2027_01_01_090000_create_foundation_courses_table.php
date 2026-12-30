<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Academic Setup > Foundation courses: which catalogue courses a batch of a major lists on its Foundation Certificate.
 * The list is per batch because the courses change between batches.
 * The certificate is bilingual, so a course also gets a Khmer title. Only links are stored here: code, titles and
 * credits stay in `courses`, so a title is typed once for every list.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('courses', function (Blueprint $table) {
            $table->string('title_kh')->nullable()->after('title');
        });

        Schema::create('foundation_courses', function (Blueprint $table) {
            $table->id();
            $table->foreignId('batch_id')->constrained('batches')->cascadeOnDelete();
            $table->foreignId('major_id')->constrained('majors')->cascadeOnDelete();
            $table->foreignId('course_id')->constrained('courses')->restrictOnDelete();
            $table->unsignedTinyInteger('semester_no'); // 1 or 2 of the foundation year
            $table->unsignedSmallInteger('sort_order')->default(0);
            $table->timestamps();

            $table->unique(['batch_id', 'major_id', 'course_id']);
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('foundation_courses');
        Schema::table('courses', function (Blueprint $table) {
            $table->dropColumn('title_kh');
        });
    }
};
