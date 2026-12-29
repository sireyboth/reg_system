<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\Str;
use Illuminate\Validation\ValidationException;

/**
 * Cookie-session login for the Next.js SPA (Laravel Sanctum "SPA authentication").
 * The browser first calls GET /sanctum/csrf-cookie, then POSTs here with the X-XSRF-TOKEN header.
 * No token is ever returned to JavaScript: the session lives in an HttpOnly cookie.
 */
class AuthenticatedSessionController extends Controller
{
    private const MAX_ATTEMPTS = 5;

    private const DECAY_SECONDS = 60;

    /**
     * Wrong passwords one account may get from all networks together before it waits. The limit above is per
     * network, so an attacker using many addresses would otherwise get 5 tries a minute from each of them.
     */
    private const ACCOUNT_MAX_ATTEMPTS = 20;

    private const ACCOUNT_DECAY_SECONDS = 1800;

    public function store(Request $request): JsonResponse
    {
        $credentials = $request->validate([
            'email' => ['required', 'string', 'email', 'max:255'],
            'password' => ['required', 'string', 'max:255'],
            'remember' => ['sometimes', 'boolean'],
        ]);

        $throttleKey = Str::lower($credentials['email']).'|'.$request->ip();

        $accountKey = 'staff-login:'.Str::lower($credentials['email']);

        $blockedKey = match (true) {
            RateLimiter::tooManyAttempts($accountKey, self::ACCOUNT_MAX_ATTEMPTS) => $accountKey,
            RateLimiter::tooManyAttempts($throttleKey, self::MAX_ATTEMPTS) => $throttleKey,
            default => null,
        };
        if ($blockedKey) {
            $seconds = RateLimiter::availableIn($blockedKey);

            return response()->json(
                ['message' => "Too many sign-in attempts. Please try again in {$seconds} seconds."],
                429,
                ['Retry-After' => $seconds],
            );
        }

        $attempt = ['email' => $credentials['email'], 'password' => $credentials['password']];

        // Lecturer accounts only sign in with their lecturer ID, where wrong passwords lock the account.
        $isLecturer = str_ends_with(Str::lower($credentials['email']), '@lecturer.invalid');
        if ($isLecturer || ! Auth::guard('web')->attempt($attempt, $request->boolean('remember'))) {
            RateLimiter::hit($throttleKey, self::DECAY_SECONDS);
            RateLimiter::hit($accountKey, self::ACCOUNT_DECAY_SECONDS);
            // Logged only for a real account: that is what shows someone guessing a staff password.
            // Unknown emails are not logged (anyone can type anything; the rate limit handles them).
            if ($target = User::where('email', $credentials['email'])->first()) {
                ActivityLog::record($target, 'Session', null, 'login_failed');
            }
            // One message for unknown email and wrong password, so accounts cannot be enumerated.
            throw ValidationException::withMessages([
                'email' => ['These credentials do not match our records.'],
            ]);
        }

        $user = Auth::guard('web')->user();

        if (! $user->is_active) {
            ActivityLog::record($user, 'Session', null, 'login_failed', ['new' => ['reason' => 'Account disabled']], $user->id);
            Auth::guard('web')->logout();
            throw ValidationException::withMessages([
                'email' => ['This account has been disabled. Contact an administrator.'],
            ]);
        }

        RateLimiter::clear($throttleKey);
        RateLimiter::clear($accountKey);

        // New session id after sign-in prevents session fixation.
        $request->session()->regenerate();

        $user->forceFill(['last_login_at' => now()])->save();
        ActivityLog::record($user, 'Session', null, 'login', null, $user->id);

        return response()->json(['message' => 'Signed in.']);
    }

    public function destroy(Request $request): JsonResponse
    {
        if ($user = $request->user()) {
            ActivityLog::record($user, 'Session', null, 'logout', null, $user->id);
        }
        Auth::guard('web')->logout();

        $request->session()->invalidate();
        $request->session()->regenerateToken();

        return response()->json(['message' => 'Signed out.']);
    }
}
