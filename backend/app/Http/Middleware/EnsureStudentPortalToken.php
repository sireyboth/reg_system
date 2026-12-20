<?php

namespace App\Http\Middleware;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Models\StudentPortalAccount;
use Closure;
use Illuminate\Http\Request;
use Laravel\Sanctum\PersonalAccessToken;
use Symfony\Component\HttpFoundation\Response;

/**
 * Digital Docs portal routes: the student's own token ("Authorization: Bearer …"), from signing in on
 * /docs. Checked here instead of with auth:sanctum, which would also accept a staff session cookie
 * from the same browser and hand the route a staff user.
 *
 * The signed-in account is put on the request: $request->attributes->get('portal_account').
 */
class EnsureStudentPortalToken
{
    use SpeaksStudentLanguage;

    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken() ? PersonalAccessToken::findToken($request->bearerToken()) : null;
        $account = $token?->tokenable;

        $expired = $token?->expires_at?->isPast() ?? false;
        if ($expired) {
            $token->delete();
        }

        if (! $account instanceof StudentPortalAccount || $expired) {
            return response()->json(['message' => $this->say(
                $request,
                'Your sign-in has ended. Please sign in again.',
                'ការចូលរបស់អ្នកបានផុតកំណត់។ សូមចូលម្តងទៀត។',
            )], 401);
        }

        $request->attributes->set('portal_account', $account);
        $request->attributes->set('portal_token', $token);

        return $next($request);
    }
}
