<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /** Takmao campus, shown by its code only (like TK and SMC). */
    public function up(): void
    {
        if (DB::table('campuses')->where('code', 'TKH')->exists()) {
            return;
        }
        DB::table('campuses')->insert(['code' => 'TKH', 'name_en' => 'TKH', 'is_active' => true, 'sort_order' => 2, 'created_at' => now(), 'updated_at' => now()]);
    }

    public function down(): void
    {
        // Only while nothing uses it, so rolling back never breaks a letter or student.
        $id = DB::table('campuses')->where('code', 'TKH')->value('id');
        if ($id && ! DB::table('letters')->where('campus_id', $id)->exists() && ! DB::table('students')->where('campus_id', $id)->exists()) {
            DB::table('campuses')->where('id', $id)->delete();
        }
    }
};
