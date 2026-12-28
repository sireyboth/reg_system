<?php

namespace App\Services\Attendance;

use App\Models\Attendance\AcademicEvent;
use App\Models\Attendance\Holiday;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * The Telegram message that warns the group three days ahead of the calendar's dates.
 * Off until the bot token and the calendar group are set (config services.telegram).
 */
class CalendarReminder
{
    private const DAYS_AHEAD = 3;

    /** Telegram refuses a longer message. */
    private const MAX_LENGTH = 4000;

    /** The message for the dates three days after $today, or null when that day has none. Telegram HTML. */
    public function message(Carbon $today): ?string
    {
        $day = $today->copy()->addDays(self::DAYS_AHEAD)->toDateString();
        $events = AcademicEvent::query()->with('batch')->whereDate('date', $day)->orderBy('batch_id')->orderBy('id')->get();
        $holidays = Holiday::query()->whereDate('date', $day)->get();
        if ($events->isEmpty() && $holidays->isEmpty()) {
            return null;
        }

        $lines = ['📅 <b>In '.self::DAYS_AHEAD.' days · '.Carbon::parse($day)->format('l, j F Y').'</b>'];
        foreach ($holidays as $holiday) {
            $lines[] = '';
            $lines[] = '🏖 '.$this->escape("{$holiday->name_en} · {$holiday->name_km}");
        }
        foreach ($events->groupBy(fn (AcademicEvent $e) => $e->batch->code ?: $e->batch->name_en) as $batch => $list) {
            $lines[] = '';
            $lines[] = '<b>'.$this->escape((string) $batch).'</b>';
            foreach ($list as $event) {
                // The sheet's own words; the batch is already the heading.
                $lines[] = '• '.$this->escape(preg_replace('/^B\s*\d+\s*/i', '', $event->title) ?: $event->title);
            }
        }

        return implode("\n", $lines);
    }

    /**
     * Sends the reminder once a day, however often the command runs.
     *
     * @return string what happened: sent, nothing, off, or already
     *
     * @throws RuntimeException when Telegram does not take the message
     */
    public function send(Carbon $today): string
    {
        $token = config('services.telegram.bot_token');
        $chat = config('services.telegram.calendar_chat_id');
        if (! $token || ! $chat) {
            return 'off';
        }
        $message = $this->message($today);
        if ($message === null) {
            return 'nothing';
        }
        $key = 'calendar-reminder:'.$today->toDateString();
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
            throw new RuntimeException('Calendar reminder failed: '.str_replace($token, '***', $e->getMessage()));
        }

        return 'sent';
    }

    /** Whole lines only, so no tag is cut in half. */
    private function parts(string $message): array
    {
        $parts = [''];
        foreach (explode("\n", $message) as $line) {
            $last = array_key_last($parts);
            if (mb_strlen($parts[$last]."\n".$line) > self::MAX_LENGTH) {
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
