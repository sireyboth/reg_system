<?php

namespace App\Services\Awp;

use App\Models\Awp\AwpActivity;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The daily Telegram alert of the work plan: per unit, what is overdue, due soon and starting today.
 * Off until the bot token and a group are set (config services.telegram).
 */
class WorkPlanReminder
{
    public function __construct(private WorkPlan $plan) {}

    /** Telegram HTML, or null when there is nothing to report. */
    public function message(CarbonImmutable $today): ?string
    {
        $day = $today->toDateString();
        $until = $today->addDays((int) config('awp.remind_days_ahead'))->toDateString();
        $open = AwpActivity::query()->where('status', '!=', 'done')->where('status', '!=', 'on_hold')
            ->where(fn ($q) => $q->where('due_date', '<=', $until)->orWhere('start_date', $day))
            ->orderBy('due_date')->orderBy('id')->get()->filter->isCounted();

        $lines = [];
        foreach (config('awp.units') as $unit => $name) {
            $mine = $open->where('unit', $unit);
            $groups = [
                '🔴 Overdue' => $mine->filter(fn ($a) => $this->plan->isOverdue($a, $day)),
                '🟠 Due soon' => $mine->filter(fn ($a) => $a->due_date >= $day && $a->due_date <= $until),
                '🟢 Starting today' => $mine->where('start_date', $day),
            ];
            if (collect($groups)->every->isEmpty()) {
                continue;
            }
            array_push($lines, '', '<b>'.$this->escape($name).'</b>');
            foreach ($groups as $title => $list) {
                if ($list->isEmpty()) {
                    continue;
                }
                $lines[] = "{$title}: {$list->count()}";
                foreach ($list->take((int) config('awp.remind_list_limit')) as $a) {
                    $due = $a->due_date ? ' · due '.CarbonImmutable::parse($a->due_date)->format('j M') : '';
                    $lines[] = '• '.$a->wbs.' '.$this->escape($a->name).$due.($a->person ? ' · '.$this->escape($a->person) : '');
                }
                if ($list->count() > (int) config('awp.remind_list_limit')) {
                    $lines[] = '  … and '.($list->count() - (int) config('awp.remind_list_limit')).' more';
                }
            }
        }

        return $lines === [] ? null : implode("\n", ['📋 <b>REG-AWP daily alert · '.$today->format('l, j F Y').'</b>', ...$lines, '', config('services.telegram.staff_url').'/awp']);
    }

    /**
     * Sends the alert once a day, however often the command runs.
     *
     * @return string what happened: sent, nothing, off, or already
     */
    public function send(CarbonImmutable $today): string
    {
        $token = config('services.telegram.bot_token');
        $chat = config('services.telegram.awp_chat_id') ?: config('services.telegram.staff_chat_id');
        if (! $token || ! $chat) {
            return 'off';
        }
        $message = $this->message($today);
        if ($message === null) {
            return 'nothing';
        }
        $key = 'awp-reminder:'.$today->toDateString();
        if (! Cache::add($key, true, now()->addDays(2))) {
            return 'already';
        }

        try {
            foreach ($this->parts($message) as $part) {
                $response = Http::timeout(10)->post("https://api.telegram.org/bot{$token}/sendMessage", ['chat_id' => $chat, 'parse_mode' => 'HTML', 'text' => $part]);
                if (! $response->successful()) {
                    throw new RuntimeException($response->status().' '.$response->json('description'));
                }
            }
        } catch (\Throwable $e) {
            Cache::forget($key); // so it can be run again

            // The address contains the bot token: never let it reach the log.
            throw new RuntimeException('Work plan alert failed: '.str_replace($token, '***', $e->getMessage()));
        }

        return 'sent';
    }

    /** Telegram refuses a long message: split on whole lines, so no tag is cut in half. */
    private function parts(string $message): array
    {
        $parts = [''];
        foreach (explode("\n", $message) as $line) {
            $last = array_key_last($parts);
            if (mb_strlen($parts[$last]."\n".$line) > 4000) {
                $parts[] = $line;
            } else {
                $parts[$last] = ltrim($parts[$last]."\n".$line, "\n");
            }
        }

        return $parts;
    }

    private function escape(string $text): string
    {
        return htmlspecialchars($text, ENT_NOQUOTES);
    }
}
