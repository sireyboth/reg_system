<?php

use Carbon\CarbonImmutable;
use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Log;
use Illuminate\Support\Facades\Schema;

/**
 * When each letter was finished (marked Done), for the monthly Certificate Letters report. From now on the Letter
 * model keeps it; this fills it in for letters that were finished before the column existed.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->timestamp('done_at')->nullable()->index();
        });

        Log::info('Letters done_at backfill', $this->backfill());
    }

    public function down(): void
    {
        Schema::table('letters', function (Blueprint $table) {
            $table->dropIndex(['done_at']);
            $table->dropColumn('done_at');
        });
    }

    /**
     * The finish date is the latest "In progress -> Done" in the change log, otherwise the issue date, otherwise
     * unknown (never today's date). Written with the query builder: updated_at stays and nothing is logged.
     *
     * @return array{from_log: int, from_issue_date: int, no_date: int}
     */
    public function backfill(): array
    {
        $counts = ['from_log' => 0, 'from_issue_date' => 0, 'no_date' => 0];

        DB::table('letters')->whereIn('status', ['done', 'reissue_pending', 'replaced'])->whereNull('done_at')
            ->select('id', 'issue_date')->chunkById(500, function ($letters) use (&$counts) {
                $finished = $this->finishedInLog($letters->pluck('id')->all());
                $dates = [];
                foreach ($letters as $letter) {
                    if (isset($finished[$letter->id])) {
                        $dates[$finished[$letter->id]][] = $letter->id;
                        $counts['from_log']++;
                    } elseif ($letter->issue_date) {
                        // Noon in Cambodia, like an imported letter: the day can never move to another month.
                        $noon = CarbonImmutable::parse(substr($letter->issue_date, 0, 10).' 12:00:00', config('students.letters.timezone'));
                        $dates[$noon->utc()->format('Y-m-d H:i:s')][] = $letter->id;
                        $counts['from_issue_date']++;
                    } else {
                        $counts['no_date']++;
                    }
                }
                foreach ($dates as $doneAt => $ids) {
                    DB::table('letters')->whereIn('id', $ids)->update(['done_at' => $doneAt]);
                }
            });

        return $counts;
    }

    /**
     * Matched on the letter's own record type and id: the log line may be filed under a certificate record or student.
     *
     * @return array<int, string> letter id => when it was last marked Done
     */
    private function finishedInLog(array $ids): array
    {
        $finished = [];
        $logs = DB::table('activity_logs')->where('record_type', 'Letter')->where('event', 'updated')
            ->whereIn('record_id', $ids)->orderBy('id')->get(['record_id', 'properties', 'created_at']);
        foreach ($logs as $log) {
            $change = json_decode((string) $log->properties, true);
            if (($change['old']['status'] ?? null) === 'in_progress' && ($change['new']['status'] ?? null) === 'done') {
                $finished[$log->record_id] = $log->created_at;
            }
        }

        return $finished;
    }
};
