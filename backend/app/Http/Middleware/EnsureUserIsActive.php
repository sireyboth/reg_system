<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Symfony\Component\HttpFoundation\Response;

/**
 * Ends the session of a user who was deactivated while signed in, so disabling an account takes
 * effect on their next request instead of when their session happens to expire.
 */
class EnsureUserIsActive
{
    public function handle(Request $request, Closure $next): Response
    {
        $user = $request->user();

        if ($user && ! $user->is_active) {
            Auth::guard('web')->logout();
            if ($request->hasSession()) {
                $request->session()->invalidate();
                $request->session()->regenerateToken();
            }
            abort(401, 'Your account has been disabled.');
        }

        // A lecturer still on the first password can only choose their own (CurrentUserResource tells the page).
        if ($user?->must_change_password && ! $request->is('api/user', 'api/user/password')) {
            abort(403, 'Choose your own password first.');
        }

        return $next($request);
    }
}
