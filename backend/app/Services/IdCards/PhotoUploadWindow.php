<?php

namespace App\Services\IdCards;

use App\Models\AppSetting;
use App\Models\Student;
use App\Models\User;
use App\Services\Students\StudentPhotos;
use Illuminate\Support\Carbon;

/**
 * Whether students may upload their ID card photo on the public portal. The registrar opens it for a
 * collection period and closes it before sending cards to print, so photos do not change after the
 * print list is made. Closed only stops the student portal: staff can still upload on the ID cards screen,
 * and students can still sign in to check and download their card.
 *
 * Two controls, both must allow it:
 *  - the switch (open by default, so the portal keeps working as before until an admin closes it);
 *  - optional dates: uploads open from `opens_at` and close at `closes_at`. Either may be left empty.
 *    They are exact instants (UTC): the screen sends the start of the first day and the start of the
 *    day after the last one, in the admin's time zone, so the portal closes at midnight local time.
 *
 * On top of that, a student waits `students.portal_photo_wait_hours` after each upload (nextUploadAt).
 *
 * Special case: an admin may give one student an upload pass (hasPass). Until it expires that student
 * may upload one photo whatever the switch, the dates or the wait say; the upload uses the pass up.
 */
class PhotoUploadWindow
{
    private const KEY = 'id_cards.student_uploads_open';

    private const OPENS_AT = 'id_cards.student_uploads_opens_at';

    private const CLOSES_AT = 'id_cards.student_uploads_closes_at';

    /** Whether the portal takes photos right now: switch on and today inside the dates. */
    public static function isOpen(): bool
    {
        $settings = self::read();

        return $settings['switch'] && self::withinDates($settings['opens_at'], $settings['closes_at']);
    }

    /**
     * @return array{student_uploads_open: bool, opens_at: ?string, closes_at: ?string, accepting_now: bool,
     *               updated_at: ?string, updated_by: ?string}
     */
    public static function state(): array
    {
        $settings = self::read();
        $row = AppSetting::query()->whereKey([self::KEY, self::OPENS_AT, self::CLOSES_AT])->latest('updated_at')->first();
        $by = $row?->updated_by ? User::query()->whereKey($row->updated_by)->value('name') : null;

        return [
            'student_uploads_open' => $settings['switch'],
            'opens_at' => $settings['opens_at']?->toIso8601String(),
            'closes_at' => $settings['closes_at']?->toIso8601String(),
            // What students see now: the switch and the dates together.
            'accepting_now' => $settings['switch'] && self::withinDates($settings['opens_at'], $settings['closes_at']),
            'updated_at' => $row?->updated_at?->toIso8601String(),
            'updated_by' => $by,
        ];
    }

    public static function set(bool $open, ?Carbon $opensAt, ?Carbon $closesAt, User $by): void
    {
        AppSetting::put(self::KEY, $open ? '1' : '0', $by->id);
        AppSetting::put(self::OPENS_AT, $opensAt?->utc()->toIso8601String(), $by->id);
        AppSetting::put(self::CLOSES_AT, $closesAt?->utc()->toIso8601String(), $by->id);
    }

    /**
     * When this student may send another photo from the portal, or null when they may now. The first
     * photo is never held back. Staff uploads also set photo_uploaded_at, so they start the wait too;
     * removing the photo on the student form lets the student upload again straight away. A photo whose
     * file is missing from storage does not count either: the card shows no photo, so the student sends it again.
     */
    public static function nextUploadAt(Student $student): ?Carbon
    {
        if (! $student->photo_path || ! $student->photo_uploaded_at) {
            return null;
        }

        $next = $student->photo_uploaded_at->copy()->addHours(config('students.portal_photo_wait_hours'));

        if (! $next->isFuture()) {
            return null;
        }

        // Only asked during the wait. When storage does not answer, the photo is taken as present.
        return rescue(fn () => StudentPhotos::disk()->exists($student->photo_path), true) ? $next : null;
    }

    /** Whether the student holds an unexpired special upload pass. */
    public static function hasPass(Student $student): bool
    {
        return $student->photo_upload_pass_until?->isFuture() ?? false;
    }

    /** Gives (until a time) or cancels (null) the pass, on every registration of the student ID like the photo. */
    public static function setPass(Student $student, ?Carbon $until): void
    {
        Student::withTrashed()->where('student_code', $student->student_code)
            ->update(['photo_upload_pass_until' => $until]);
    }

    /** @return array{switch: bool, opens_at: ?Carbon, closes_at: ?Carbon} */
    private static function read(): array
    {
        $values = AppSetting::query()->whereKey([self::KEY, self::OPENS_AT, self::CLOSES_AT])->pluck('value', 'key');
        $date = fn (?string $value) => $value ? Carbon::parse($value) : null;

        return [
            'switch' => ($values[self::KEY] ?? '1') === '1',
            'opens_at' => $date($values[self::OPENS_AT] ?? null),
            'closes_at' => $date($values[self::CLOSES_AT] ?? null),
        ];
    }

    private static function withinDates(?Carbon $opensAt, ?Carbon $closesAt): bool
    {
        return (! $opensAt || ! $opensAt->isFuture()) && (! $closesAt || $closesAt->isFuture());
    }
}
