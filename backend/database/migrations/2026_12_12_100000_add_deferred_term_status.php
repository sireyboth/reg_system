<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

/** Adds the "Deferred" semester status (counted by the monthly report) to databases seeded before it existed. */
return new class extends Migration
{
    public function up(): void
    {
        $exists = DB::table('lookup_options')->where('type', 'term_status')->where('code', 'deferred')->exists();
        if (! $exists) {
            $dropoutOrder = DB::table('lookup_options')->where('type', 'term_status')->where('code', 'dropout')->value('sort_order');
            DB::table('lookup_options')->insert([
                'type' => 'term_status',
                'code' => 'deferred',
                'name_en' => 'Deferred',
                'name_kh' => 'ពន្យារការសិក្សា',
                'sort_order' => $dropoutOrder ?? 99,
                'is_active' => true,
                'created_at' => now(),
                'updated_at' => now(),
            ]);
        }
    }

    public function down(): void
    {
        DB::table('lookup_options')->where('type', 'term_status')->where('code', 'deferred')->delete();
    }
};
