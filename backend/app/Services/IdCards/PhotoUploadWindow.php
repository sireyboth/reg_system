<?php

namespace App\Services\IdCards;

use App\Models\AppSetting;
use App\Models\User;

/**
 * Whether students may upload their ID card photo on the public portal. The registrar opens it for a
 * collection period and closes it before sending cards to print, so photos do not change after the
 * print list is made. Closed only stops the student portal: staff can still upload on the ID cards screen,
 * and students can still sign in to check and download their card.
 *
 * Open by default, so the portal keeps working as before until an admin closes it.
 */
class PhotoUploadWindow
{
    private const KEY = 'id_cards.student_uploads_open';

    public static function isOpen(): bool
    {
        return AppSetting::get(self::KEY, '1') === '1';
    }

    /** @return array{student_uploads_open: bool, updated_at: ?string, updated_by: ?string} */
    public static function state(): array
    {
        $row = AppSetting::query()->whereKey(self::KEY)->first();
        $by = $row?->updated_by ? User::query()->whereKey($row->updated_by)->value('name') : null;

        return [
            'student_uploads_open' => $row === null || $row->value === '1',
            'updated_at' => $row?->updated_at?->toIso8601String(),
            'updated_by' => $by,
        ];
    }

    public static function set(bool $open, User $by): void
    {
        AppSetting::put(self::KEY, $open ? '1' : '0', $by->id);
    }
}
