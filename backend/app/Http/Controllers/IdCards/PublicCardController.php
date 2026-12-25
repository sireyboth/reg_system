<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\IdCards\CardLinks;
use App\Services\IdCards\CardValidity;
use Illuminate\Http\JsonResponse;

/**
 * What a scanned ID card QR code shows. The token in the link is signed (CardLinks), so cards cannot
 * be found by guessing. Rate limited per IP.
 *
 * - Active: the card is valid (CardValidity: the student studies this semester). The card's
 *   details are shown with the student's current photo (the latest upload, as a link that expires),
 *   so the person checking can compare the face. The QR link itself is left out.
 * - Expired: anything else (dropped out, deferred, moved out, no current semester...). Only the
 *   student ID is returned, so a lost or old card shows nobody's details.
 */
class PublicCardController extends Controller
{
    public function show(string $token): JsonResponse
    {
        $student = CardLinks::resolve($token);
        abort_unless($student, 404, 'This ID card could not be found.');

        if (! CardValidity::isValid($student)) {
            return response()->json(['data' => ['status' => 'expired', 'student_code' => $student->student_code]]);
        }

        $card = (new IdCardResource($student->load(Student::ID_CARD_RELATIONS)))->resolve();
        unset($card['qr_value'], $card['upload_pass_until'], $card['portal_sign_ins'], $card['printed_at'], $card['exported_at']);

        return response()->json(['data' => ['status' => 'active', 'card' => $card]]);
    }
}
