<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    /**
     * Score entry (exam step 07): one score out of 100 per student seat, and when each room's scores were
     * last saved. Only paid students who were not marked Reject (absent) may have a score.
     */
    public function up(): void
    {
        Schema::table('exam_assignments', function (Blueprint $table) {
            $table->decimal('score', 5, 2)->nullable();
        });

        Schema::table('exam_sections', function (Blueprint $table) {
            $table->timestamp('scores_saved_at')->nullable();
            $table->foreignId('scores_saved_by')->nullable()->constrained('users')->nullOnDelete();
        });
    }

    public function down(): void
    {
        Schema::table('exam_sections', function (Blueprint $table) {
            $table->dropConstrainedForeignId('scores_saved_by');
            $table->dropColumn('scores_saved_at');
        });

        Schema::table('exam_assignments', function (Blueprint $table) {
            $table->dropColumn('score');
        });
    }
};
