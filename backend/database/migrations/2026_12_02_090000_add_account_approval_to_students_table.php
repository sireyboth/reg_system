<?php

use App\Models\LookupOption;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

return new class extends Migration
{
    public function up(): void
    {
        Schema::table('students', function (Blueprint $table) {
            // Excel "Account Approved Dro/Deff/Move/Out/Graduate": whether accounting allows the student to
            // drop out, defer, move, leave or graduate (lookup_options, type account_approval), and the date.
            $table->foreignId('account_approval_option_id')->nullable()->after('paid_option_id')
                ->constrained('lookup_options')->restrictOnDelete();
            $table->date('account_approved_at')->nullable()->after('account_approval_option_id');
        });

        // ដែលអោយ is no longer kept.
        Schema::table('student_scholarships', function (Blueprint $table) {
            $table->dropColumn('given_by');
        });

        foreach (config('students.option_types.account_approval.defaults') as $order => $option) {
            LookupOption::query()->firstOrCreate(
                ['type' => 'account_approval', 'code' => $option['code']],
                [...$option, 'sort_order' => $order],
            );
        }
    }

    public function down(): void
    {
        Schema::table('students', function (Blueprint $table) {
            $table->dropConstrainedForeignId('account_approval_option_id');
            $table->dropColumn('account_approved_at');
        });

        Schema::table('student_scholarships', function (Blueprint $table) {
            $table->string('given_by')->nullable()->after('scholarship_type');
        });
    }
};
