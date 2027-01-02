<?php

namespace App\Services\Reports;

use App\Models\AppSetting;
use App\Models\Attendance\AttendanceClass;
use App\Models\Attendance\TelegramContact;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use RuntimeException;

/**
 * Sends the day's statistics to one Telegram user through the office bot. A bot can only write to someone
 * who pressed Start and shared their number with it (TelegramContact). Totals only, no student's name.
 */
class DailyStatisticsSender
{
    private const SETTING = 'daily_statistics_telegram';

    /** @return array{to: string, enabled: bool, ready: bool} ready = the bot knows this person */
    public static function settings(): array
    {
        $saved = json_decode((string) AppSetting::get(self::SETTING), true) ?: [];
        $to = (string) ($saved['to'] ?? '');

        return ['to' => $to, 'enabled' => (bool) ($saved['enabled'] ?? false), 'ready' => $to !== '' && TelegramContact::findByTyped($to) !== null];
    }

    public static function save(string $to, bool $enabled, int $userId): void
    {
        AppSetting::put(self::SETTING, json_encode(['to' => trim($to), 'enabled' => $enabled]), $userId);
    }

    /**
     * The evening send: nothing while switched off, and once a day however often it is run.
     *
     * @return string sent, off or already
     */
    public function sendDaily(): string
    {
        $settings = self::settings();
        if (! $settings['enabled'] || $settings['to'] === '') {
            return 'off';
        }
        $key = 'daily-statistics-sent:'.AttendanceClass::localToday()->format('Y-m-d');
        if (! Cache::add($key, true, now()->addDays(2))) {
            return 'already';
        }

        try {
            $this->send($settings['to']);
        } catch (\Throwable $e) {
            Cache::forget($key); // so it can be run again
            throw $e;
        }

        return 'sent';
    }

    /** @throws RuntimeException with a reason staff can read */
    public function send(string $to): void
    {
        $token = config('services.telegram.bot_token');
        if (! $token) {
            throw new RuntimeException('The Telegram bot is not set up yet (TELEGRAM_BOT_TOKEN).');
        }
        $contact = TelegramContact::findByTyped($to);
        if (! $contact) {
            throw new RuntimeException("{$to} has not contacted the office bot yet. On that phone: open the bot, press Start and share the phone number.");
        }

        // The exception's message holds the address with the token in it, so it is never passed on.
        $response = rescue(fn () => Http::timeout(15)->post("https://api.telegram.org/bot{$token}/sendMessage", [
            'chat_id' => $contact->chat_id, 'parse_mode' => 'HTML', 'text' => $this->message(),
        ]), null, false);
        if (! $response?->successful()) {
            throw new RuntimeException('Telegram did not accept the message. Check that the bot is not blocked, then try again.');
        }
    }

    /** Telegram HTML, narrow enough for a phone. */
    public function message(): string
    {
        $daily = (new DailyStatistics)->toArray();
        $board = (new YearOneBoard)->toArray();
        $escape = fn (string $text) => htmlspecialchars($text, ENT_NOQUOTES);
        $now = AttendanceClass::localToday()->format('l, j F Y');
        $names = collect($daily['campuses'])->keyBy('id');
        $short = fn (array $campus) => mb_substr($names->get($campus['id'])['code'] ?? '' ?: $campus['label'], 0, 11);

        $table = function (string $period) use ($daily, $short): string {
            $line = fn (string $name, array $c) => sprintf('%s%s%4d%4d%4d', $name, str_repeat(' ', max(1, 12 - mb_strlen($name))), $c['new'], $c['total_in'], $c['total_out']);
            $lines = [sprintf('%-12s%4s%4s%4s', 'Campus', 'New', 'In', 'Out')];
            $sum = array_fill_keys(['new', 'total_in', 'total_out'], 0);
            foreach ($daily['campuses'] as $campus) {
                $lines[] = $line($short($campus), $campus[$period]);
                foreach ($sum as $key => $value) {
                    $sum[$key] = $value + $campus[$period][$key];
                }
            }
            $lines[] = $line('TOTAL', $sum);

            return '<pre>'.htmlspecialchars(implode("\n", $lines), ENT_NOQUOTES).'</pre>';
        };
        $detail = function (array $values) use ($daily, $escape): string {
            $list = fn (array $labels) => implode(' · ', array_map(fn ($key, $label) => $escape($label).' '.$values[$key], array_keys($labels), $labels));

            return '⬅️ In: '.$list($daily['in'])."\n".'➡️ Out: '.$list($daily['out']);
        };
        $todayRow = collect($daily['days'])->firstWhere('date', $daily['today']);

        $text = ['📊 <b>Daily student statistics</b>', $now, '', '<b>TODAY</b>', $table('today'), $detail($todayRow), '', '<b>THIS MONTH</b>', $table('month'), $detail($daily['total'])];

        if ($board['campuses']) {
            $text[] = '';
            $text[] = '🎓 <b>'.$escape($board['batch_label']).' paid for Year 1</b> (today '.$board['paid_today']['total'].')';
            foreach ($board['campuses'] as $campus) {
                $id = $campus['id'];
                $text[] = $escape($campus['label']).': <b>'.number_format($board['total']['values'][$id]).'</b>'
                    .($board['target']['values'][$id] ? ' / '.number_format($board['target']['values'][$id]).' ('.number_format($board['percent']['values'][$id], 2).'%)' : '');
            }
            $text[] = 'Total: <b>'.number_format($board['total']['total']).'</b>'
                .($board['target']['total'] ? ' / '.number_format($board['target']['total']).' ('.number_format($board['percent']['total'], 2).'%)' : '');
        }

        return implode("\n", $text);
    }
}
