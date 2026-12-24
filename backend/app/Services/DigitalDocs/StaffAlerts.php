<?php

namespace App\Services\DigitalDocs;

use App\Models\Student;
use App\Models\StudentContract;
use App\Models\StudentRequest;
use Illuminate\Support\Facades\Http;

use function Illuminate\Support\defer;

/**
 * Telegram alerts to the staff group: a student sent a Drop Out / Long Leave request, or a contract was
 * made. Off until the bot token and group ID are set (config services.telegram).
 *
 * A group message can be forwarded and stays on people's phones, so it mostly says who and what. Phone
 * and attachments stay in the system, behind staff sign-in. The reason is sent for Drop Out only (the
 * registrar's choice); a Long Leave reason stays in the system.
 *
 * Alerts are sent after the response (there is no queue worker) and are not retried: a failure is logged,
 * and the request or contract is still in its list.
 */
class StaffAlerts
{
    public function requestSent(StudentRequest $request, Student $student): void
    {
        $leave = $request->type === 'long_leave';

        if ($leave) {
            $days = (int) $request->request_date->diffInDays($request->return_date);
            $when = '📅 <b>'.$request->request_date->format('j M Y').' → '.$request->return_date->format('j M Y')."</b> ({$days} days)";
        } else {
            $when = '📅 <b>'.$request->request_date->format('j M Y').'</b>';
        }

        // Colour by type, so staff can tell the alerts apart at a glance.
        $this->send($request->reference, [
            ($leave ? '🟠' : '🔴').' <b>NEW '.($leave ? 'LONG LEAVE' : 'DROP OUT').' REQUEST</b>',
            "<code>{$request->reference}</code> · ⏳ Waiting for review",
            '',
            ...$this->studentLines(StudentContracts::snapshot($student), $student->current_year_level, $student->current_semester),
            '',
            $when,
            ...($leave ? [] : ['', '📝 <b>Reason</b>', $this->escape($request->reason)]),
        ], 'Review request', $leave ? '/digital-docs/long-leave' : '/digital-docs/drop-out');
    }

    public function contractMade(StudentContract $contract, string $staffName): void
    {
        $this->send($contract->reference, [
            '🔵 <b>NEW CONTRACT</b>',
            "<code>{$contract->reference}</code>".($contract->is_special ? ' · ⚠️ Special case' : ''),
            '',
            ...$this->studentLines($contract->snapshot, $contract->year_level, $contract->semester),
            '',
            '📅 <b>'.$contract->contract_date->format('j M Y').'</b>',
            '✍️ Made by '.$this->escape($staffName),
        ], 'Open contracts', '/digital-docs/contracts');
    }

    /**
     * Who the student is and what they study. A part the record has nothing for is left out.
     *
     * @param  array<string, mixed>  $student  StudentContracts::snapshot()
     */
    private function studentLines(array $student, ?int $year, ?int $semester): array
    {
        $names = array_map(
            fn ($name) => '<b>'.$this->escape($name).'</b>',
            array_values(array_filter([$student['name_kh'], $student['name_en']])),
        );
        if ($names) {
            $names[0] = '👤 '.$names[0];
        }

        // Batches are saved as "23" or "Batch 23": say "Batch" once.
        $batch = $student['batch']['name_en'] ?? null;
        if ($batch !== null && ! str_starts_with(mb_strtolower($batch), 'batch')) {
            $batch = "Batch {$batch}";
        }
        $term = implode(', ', array_filter([$year ? "Year {$year}" : null, $semester ? "Semester {$semester}" : null]));
        $class = implode(' · ', array_filter([$batch, $term]));

        $study = array_filter([
            isset($student['major']) ? '🎓 '.$this->escape($student['major']['name_en']) : null,
            $class !== '' ? $this->escape($class) : null,
            isset($student['campus']) ? '📍 '.$this->escape($student['campus']['name_en']) : null,
        ]);

        return [
            ...$names,
            'ID: <code>'.$this->escape($student['student_code']).'</code>',
            ...($study ? ['', ...array_values($study)] : []),
        ];
    }

    /** Messages are sent as Telegram HTML: a < or & in a name must not be read as a tag. */
    private function escape(string $text): string
    {
        return htmlspecialchars($text, ENT_NOQUOTES);
    }

    /** @param  string[]  $lines  Telegram HTML */
    private function send(string $reference, array $lines, string $linkLabel, string $page): void
    {
        $token = config('services.telegram.bot_token');
        $chatId = config('services.telegram.staff_chat_id');
        if (! $token || ! $chatId) {
            return;
        }

        $url = config('services.telegram.staff_url').$page;
        $message = ['chat_id' => $chatId, 'parse_mode' => 'HTML', 'link_preview_options' => ['is_disabled' => true]];

        // Telegram refuses a button to localhost, so a button needs a public https site.
        if (str_starts_with($url, 'https://')) {
            $message['reply_markup'] = ['inline_keyboard' => [[['text' => "📋 {$linkLabel}", 'url' => $url]]]];
        } else {
            array_push($lines, '', "📋 {$linkLabel}: {$url}");
        }
        $message['text'] = implode("\n", $lines);

        defer(function () use ($token, $message, $reference) {
            try {
                $response = Http::timeout(5)->post("https://api.telegram.org/bot{$token}/sendMessage", $message);
                $error = $response->successful() ? null : $response->status().' '.$response->json('description');
            } catch (\Throwable $e) {
                $error = $e->getMessage();
            }

            if ($error !== null) {
                // The address contains the bot token: never let it reach the log.
                report(new \RuntimeException("Telegram alert for {$reference} failed: ".str_replace($token, '***', $error)));
            }
        });
    }
}
