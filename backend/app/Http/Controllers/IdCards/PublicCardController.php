<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\IdCards\CardLinks;
use Illuminate\Http\JsonResponse;

/**
 * What a scanned ID card QR code shows. The token in the link is signed (CardLinks), so cards cannot
 * be found by guessing. Rate limited per IP.
 *
 * - Active: the student is on the main list now (current semester status is one of the Monthly
 *   Report's active statuses) and has a major, shift and campus. The card's details are shown.
 * - Expired: anything else (dropped out, deferred, moved out, no current semester...). Only the
 *   student ID is returned, so a lost or old card shows nobody's details.
 */
class PublicCardController extends Controller
{
    public function show(string $token): JsonResponse
    {
        $student = CardLinks::resolve($token);
        abort_unless($student, 404, 'This ID card could not be found.');

        if (! self::isActive($student)) {
            return response()->json(['data' => ['status' => 'expired', 'student_code' => $student->student_code]]);
        }

        $card = (new IdCardResource($student->load(Student::ID_CARD_RELATIONS)))->resolve();

        return response()->json(['data' => ['status' => 'active', 'card' => $card]]);
    }

    /** On the main list this semester, in a major, shift and campus. */
    public static function isActive(Student $student): bool
    {
        if (! $student->major_id || ! $student->shift_id || ! $student->campus_id) {
            return false;
        }
        if (! $student->current_year_level || ! $student->current_semester) {
            return false;
        }

        // Status of the current semester: the newest term record for the current year and semester.
        $status = $student->termRecords()->reorder()
            ->where('year_level', $student->current_year_level)
            ->where('semester', $student->current_semester)
            ->orderByDesc('id')
            ->value('status');

        return in_array($status, (array) config('students.monthly_report.active'), true);
    }
}
