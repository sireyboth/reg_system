<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Registration rule changed to the registrar's: one registration per Student ID + Major + Batch.
 * The Status column (New / Old) no longer decides duplicates, and the same student may have a new
 * registration in another batch (left one batch, came back in a later one).
 *
 * If existing rows already break the new rule (same ID + Major + Batch twice, e.g. one "New" and one
 * blank), the migration stops and lists them: deciding which row to keep is the registrar's call,
 * so nothing is merged or deleted here. Soft-deleted rows count too (they still hold their slot).
 */
return new class extends Migration
{
    public function up(): void
    {
        $this->assertNoClashes(['student_code', 'major_id', 'batch_id'], 'ID + Major + Batch');

        Schema::table('students', function (Blueprint $table) {
            $table->dropUnique(['student_code', 'status', 'major_id']);
            $table->unique(['student_code', 'major_id', 'batch_id']);
        });
    }

    public function down(): void
    {
        $this->assertNoClashes(['student_code', 'status', 'major_id'], 'ID + Status + Major');

        Schema::table('students', function (Blueprint $table) {
            $table->dropUnique(['student_code', 'major_id', 'batch_id']);
            $table->unique(['student_code', 'status', 'major_id']);
        });
    }

    /** @param  list<string>  $columns */
    private function assertNoClashes(array $columns, string $label): void
    {
        $clashes = DB::table('students')
            ->select([...$columns, DB::raw('count(*) as total')])
            ->groupBy($columns)
            ->havingRaw('count(*) > 1')
            ->limit(30)
            ->get();

        if ($clashes->isEmpty()) {
            return;
        }

        $list = $clashes->map(fn ($c) => collect($columns)->map(fn ($col) => "{$col}=".($c->{$col} ?? 'blank'))->implode(', ')." ({$c->total} rows)")
            ->implode("\n  ");

        throw new RuntimeException("Students already registered twice with the same {$label}; fix these first:\n  {$list}");
    }
};
