<?php

namespace App\Models\Attendance;

use Illuminate\Database\Eloquent\Model;

/** One private chat with the office's bot. */
class TelegramContact extends Model
{
    protected $guarded = ['id'];

    /** The contact for what the office typed: a phone number or a @username. */
    public static function findByTyped(string $typed): ?self
    {
        $value = trim($typed);

        return preg_match('/^\+?[\d\s]+$/', $value)
            ? self::query()->where('phone', self::localPhone($value))->latest('updated_at')->first()
            : self::query()->where('username', strtolower(ltrim($value, '@')))->latest('updated_at')->first();
    }

    /** "+855 96 800 0113", "855968000113" and "096 8000 113" are one number. */
    public static function localPhone(string $phone): string
    {
        $digits = preg_replace('/^00/', '', preg_replace('/\D/', '', $phone));

        return preg_replace('/^855/', '0', $digits);
    }
}
