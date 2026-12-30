<?php

namespace App\Http\Controllers\Auth;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Services\Attendance\LecturerAccounts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Auth;
use Illuminate\Support\Facades\Hash;
use Illuminate\Validation\Rules\Password;
use Illuminate\Validation\ValidationException;

/** Lecturers sign in with their lecturer ID (LecturerAccounts), then use the same session as staff. */
class LecturerSessionController extends Controller
{
    public function store(Request $request, LecturerAccounts $accounts): JsonResponse
    {
        $data = $request->validate([
            'code' => ['required', 'string', 'max:50'],
            'password' => ['required', 'string', 'max:255'],
            'remember' => ['sometimes', 'boolean'],
        ]);
        $user = $accounts->attempt($data['code'], $data['password']);

        Auth::guard('web')->login($user, $request->boolean('remember'));
        $request->session()->regenerate();
        ActivityLog::record($user, 'Session', null, 'login', null, $user->id);

        return response()->json(['message' => 'Signed in.']);
    }

    /** Any signed-in user changes their own password; for a lecturer it is optional, so theirs may be shorter. */
    public function changePassword(Request $request): JsonResponse
    {
        $rule = LecturerAccounts::isLecturerAccount($request->user()) ? Password::min(6) : Password::defaults();
        $data = $request->validate([
            'current_password' => ['required', 'string', 'max:255'],
            'password' => ['required', 'string', 'confirmed', 'different:current_password', $rule],
        ]);
        $user = $request->user();
        if (! Hash::check($data['current_password'], $user->password)) {
            throw ValidationException::withMessages(['current_password' => ['The current password is not correct.']]);
        }
        $user->forceFill(['password' => $data['password'], 'must_change_password' => false])->save();

        return response()->json(['message' => 'Password changed.']);
    }
}
