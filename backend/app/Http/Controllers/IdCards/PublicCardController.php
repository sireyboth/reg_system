<?php

namespace App\Http\Controllers\IdCards;

use App\Http\Controllers\Controller;
use App\Http\Resources\IdCardResource;
use App\Models\Student;
use App\Services\IdCards\CardLinks;

/**
 * What a scanned ID card QR code shows: the card's own details (IdCardResource), nothing more. The
 * token in the link is signed (CardLinks), so cards cannot be found by guessing. Rate limited per IP.
 */
class PublicCardController extends Controller
{
    public function show(string $token): IdCardResource
    {
        $student = CardLinks::resolve($token);
        abort_unless($student, 404, 'This ID card could not be found.');

        return new IdCardResource($student->load(Student::ID_CARD_RELATIONS));
    }
}
