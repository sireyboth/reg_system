<?php

namespace App\Services\IdCards;

use App\Models\Student;

/**
 * The link in an ID card's QR code. Scanning it opens a public page that shows the whole card, so
 * anyone can check a card is genuine. The link carries the student's id plus a signature made with
 * APP_KEY, so cards cannot be looked up by guessing ids, and a link stays valid for the life of the
 * card. Changing APP_KEY invalidates every printed QR code.
 */
class CardLinks
{
    public static function token(Student $student): string
    {
        return $student->id.'-'.self::signature($student->id);
    }

    /** E.g. https://app.example.com/card/42-1a2b3c4d5e6f7a8b */
    public static function url(Student $student): string
    {
        return rtrim((string) config('students.card_scan_url'), '/').'/'.self::token($student);
    }

    /** The student a scanned token belongs to, or null if it is malformed or forged. */
    public static function resolve(string $token): ?Student
    {
        if (! preg_match('/^(\d{1,12})-([a-f0-9]{16})$/', $token, $m)) {
            return null;
        }

        return hash_equals(self::signature((int) $m[1]), $m[2]) ? Student::find((int) $m[1]) : null;
    }

    private static function signature(int $id): string
    {
        return substr(hash_hmac('sha256', 'id-card|'.$id, (string) config('app.key')), 0, 16);
    }
}
