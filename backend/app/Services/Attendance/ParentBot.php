<?php

namespace App\Services\Attendance;

use App\Models\Attendance\TelegramContact;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Illuminate\Validation\ValidationException;

/**
 * Sends a report card to a parent through the office's Telegram bot (the bot of the staff alerts).
 * Telegram lets a bot write only to people who wrote to it first, so a parent presses Start once
 * and shares their phone number; the office then only has to type that number (or their @username).
 */
class ParentBot
{
    /** The address parents open to start the bot, or null while no bot is set up. */
    public function link(): ?string
    {
        if (! $this->token()) {
            return null;
        }
        $key = 'parent-bot-username';
        $username = Cache::get($key);
        if (! $username) {
            $username = rescue(fn () => Http::timeout(5)->get($this->url('getMe'))->json('result.username'), null, false);
            if (! $username) {
                return null;
            }
            Cache::put($key, $username, now()->addDay());
        }

        return "https://t.me/{$username}";
    }

    /** Telegram sends this back with every update, so nobody else can post to the webhook. */
    public function webhookSecret(): string
    {
        return hash_hmac('sha256', (string) $this->token(), (string) config('app.key'));
    }

    /**
     * @throws ValidationException when the file did not reach the parent, so no send is recorded
     */
    public function sendDocument(string $typed, UploadedFile $file, string $fileName): void
    {
        if (! $this->token()) {
            $this->fail('The Telegram bot is not set up yet (TELEGRAM_BOT_TOKEN).');
        }
        $contact = TelegramContact::findByTyped($typed);
        if (! $contact) {
            $this->fail('This parent has not contacted the office bot yet. Ask them to open the bot, press Start and share their phone number.');
        }

        // The exception's message holds the address with the token in it, so it is never passed on.
        $response = rescue(fn () => Http::timeout(30)
            ->attach('document', $file->getContent(), $fileName)
            ->post($this->url('sendDocument'), ['chat_id' => $contact->chat_id]), null, false);

        if (! $response) {
            $this->fail('Telegram could not be reached. Nothing was recorded; try again.');
        }
        if (! $response->successful()) {
            $this->fail($response->status() === 403
                ? 'The parent has blocked the office bot. Ask them to open it and press Start again.'
                : 'Telegram did not accept the file. Nothing was recorded; try again.');
        }
    }

    /** One update from Telegram: remember who wrote, and ask for their phone number. */
    public function handle(array $update): void
    {
        $message = $update['message'] ?? null;
        // Private chats only: the same bot sits in the staff group.
        if (($message['chat']['type'] ?? null) !== 'private') {
            return;
        }
        $from = $message['from'] ?? [];
        $shared = $message['contact'] ?? null;
        // Only their own number: a forwarded contact card of someone else has another user_id.
        $phone = $shared && ($shared['user_id'] ?? null) === ($from['id'] ?? null) ? TelegramContact::localPhone($shared['phone_number']) : null;
        $username = isset($from['username']) ? strtolower($from['username']) : null;
        $chatId = $message['chat']['id'];

        // A number or username that moved to another account no longer points to the old chat.
        foreach (array_filter(['username' => $username, 'phone' => $phone]) as $column => $value) {
            TelegramContact::query()->where($column, $value)->where('chat_id', '!=', $chatId)->update([$column => null]);
        }

        $contact = TelegramContact::query()->firstOrNew(['chat_id' => $chatId]);
        $contact->fill([
            'username' => $username,
            'name' => mb_substr(trim(($from['first_name'] ?? '').' '.($from['last_name'] ?? '')), 0, 120),
        ] + ($phone ? ['phone' => $phone] : []))->save();

        $this->reply($chatId, $contact->phone !== null);
    }

    private function reply(int $chatId, bool $registered): void
    {
        $body = $registered
            ? ['text' => "✅ បានចុះឈ្មោះរួច។ ការិយាល័យអាចផ្ញើរបាយការណ៍សិក្សាមកអ្នកនៅទីនេះ។\nYou are registered. The office can now send you report cards here.", 'reply_markup' => ['remove_keyboard' => true]]
            : ['text' => "សូមចុចប៊ូតុងខាងក្រោម ដើម្បីផ្ញើលេខទូរស័ព្ទរបស់អ្នក។\nTap the button below to share your phone number with the office.", 'reply_markup' => [
                'keyboard' => [[['text' => '📱 ផ្ញើលេខទូរស័ព្ទ / Share my phone number', 'request_contact' => true]]],
                'resize_keyboard' => true,
                'one_time_keyboard' => true,
            ]];

        rescue(fn () => Http::timeout(10)->post($this->url('sendMessage'), ['chat_id' => $chatId] + $body), null, false);
    }

    private function token(): ?string
    {
        return config('services.telegram.bot_token');
    }

    private function url(string $method): string
    {
        return "https://api.telegram.org/bot{$this->token()}/{$method}";
    }

    private function fail(string $message): never
    {
        throw ValidationException::withMessages(['parent_telegram' => $message]);
    }
}
