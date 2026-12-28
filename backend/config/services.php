<?php

return [

    /*
    |--------------------------------------------------------------------------
    | Third Party Services
    |--------------------------------------------------------------------------
    |
    | This file is for storing the credentials for third party services such
    | as Mailgun, Postmark, AWS and more. This file provides the de facto
    | location for this type of information, allowing packages to have
    | a conventional file to locate the various service credentials.
    |
    */

    'postmark' => [
        'key' => env('POSTMARK_API_KEY'),
    ],

    'resend' => [
        'key' => env('RESEND_API_KEY'),
    ],

    'ses' => [
        'key' => env('AWS_ACCESS_KEY_ID'),
        'secret' => env('AWS_SECRET_ACCESS_KEY'),
        'region' => env('AWS_DEFAULT_REGION', 'us-east-1'),
    ],

    // Alerts to the staff group (Digital Docs requests and contracts). Empty token or group ID = off.
    'telegram' => [
        'bot_token' => env('TELEGRAM_BOT_TOKEN'),
        'staff_chat_id' => env('TELEGRAM_STAFF_CHAT_ID'),
        // The group that gets the academic calendar's one-week reminders (CalendarReminder), e.g. @GroupName.
        'calendar_chat_id' => env('TELEGRAM_CALENDAR_CHAT_ID'),
        // Group for the daily work plan alert (WorkPlanReminder). Empty = the staff group.
        'awp_chat_id' => env('TELEGRAM_AWP_CHAT_ID'),
        // The staff site the message links to.
        'staff_url' => rtrim(trim(explode(',', env('FRONTEND_URLS', 'http://localhost:3000'))[0]), '/'),
    ],

    'slack' => [
        'notifications' => [
            'bot_user_oauth_token' => env('SLACK_BOT_USER_OAUTH_TOKEN'),
            'channel' => env('SLACK_BOT_USER_DEFAULT_CHANNEL'),
        ],
    ],

];
