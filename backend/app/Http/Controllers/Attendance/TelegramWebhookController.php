<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Services\Attendance\ParentBot;
use Illuminate\Http\Request;
use Illuminate\Http\Response;

/** Where Telegram delivers what people write to the office bot. */
class TelegramWebhookController extends Controller
{
    public function __invoke(Request $request, ParentBot $bot): Response
    {
        abort_unless(
            config('services.telegram.bot_token')
                && hash_equals($bot->webhookSecret(), (string) $request->header('X-Telegram-Bot-Api-Secret-Token')),
            403,
        );
        $bot->handle($request->all());

        return response()->noContent();
    }
}
