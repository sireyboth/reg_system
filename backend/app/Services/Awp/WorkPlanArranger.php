<?php

namespace App\Services\Awp;

use App\Models\Awp\AwpActivity;
use Illuminate\Support\Facades\DB;

/** Renumbers activities so related ones sit together, in the order of config `awp.arrange`. */
class WorkPlanArranger
{
    /**
     * Listed activities swap the numbers they already hold under their main activity; anything else keeps
     * its number. Running it again changes nothing. Returns how many activities got a new number.
     */
    public function arrange(int $year): int
    {
        $order = array_flip(config('awp.arrange'));
        $moves = AwpActivity::query()->where('year', $year)->get(['id', 'wbs', 'name'])
            ->filter(fn (AwpActivity $a) => $a->isCounted() && isset($order[$a->name]))
            ->groupBy(fn (AwpActivity $a) => substr($a->wbs, 0, strrpos($a->wbs, '.')))
            ->flatMap(function ($group) use ($order) {
                $numbers = $group->pluck('wbs')->sort('version_compare')->values();

                return $group->sortBy(fn (AwpActivity $a) => $order[$a->name])->values()
                    ->map(fn (AwpActivity $a, int $i) => ['id' => $a->id, 'from' => $a->wbs, 'to' => $numbers[$i]]);
            })
            ->filter(fn (array $move) => $move['from'] !== $move['to']);

        DB::transaction(function () use ($moves) {
            // Two passes: a number is unique per year, so it must be free before another row takes it.
            foreach ($moves as $move) {
                DB::table('awp_activities')->where('id', $move['id'])->update(['wbs' => "moving-{$move['id']}"]);
            }
            foreach ($moves as $move) {
                DB::table('awp_activities')->where('id', $move['id'])->update(['wbs' => $move['to']]);
            }
        });

        return $moves->count();
    }
}
