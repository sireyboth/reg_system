<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Support\Facades\DB;

return new class extends Migration
{
    /**
     * The registrar's Khmer names for the certificate letter types. Only rows still holding the
     * name the first migration shipped are changed, so a name edited in Academic Setup is kept.
     */
    private const NAMES = [
        'status_certification' => ['លិខិតបញ្ជាក់ស្ថានភាព', 'លិខិតបញ្ជាក់ការសិក្សា'],
        'foundation' => ['Foundation', 'សញ្ញាបត្រឆ្នាំមូលដ្ឋាន'],
        'pro_certificate_aa' => ['Pro. Certificate-AA', 'សញ្ញាបត្របណ្ដោះអាសន្ន AA'],
        'pro_certificate_ba' => ['Pro. Certificate-BA', 'សញ្ញាបត្របណ្ដោះអាសន្ន BA'],
        'original_certificate' => ['វិញ្ញាបនបត្រដើម', 'សញ្ញាបត្របរិញ្ញាបត្រ'],
    ];

    public function up(): void
    {
        foreach (self::NAMES as $code => [$old, $new]) {
            DB::table('lookup_options')->where('type', 'letter_type')->where('code', $code)->where('name_kh', $old)->update(['name_kh' => $new]);
        }
    }

    public function down(): void
    {
        foreach (self::NAMES as $code => [$old, $new]) {
            DB::table('lookup_options')->where('type', 'letter_type')->where('code', $code)->where('name_kh', $new)->update(['name_kh' => $old]);
        }
    }
};
