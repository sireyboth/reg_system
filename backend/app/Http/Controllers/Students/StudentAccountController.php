<?php

namespace App\Http\Controllers\Students;

use App\Http\Controllers\Controller;
use App\Models\Student;
use App\Models\StudentPortalAccount;
use App\Services\Students\StudentSignIn;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/** The office's side of student sign-ins: who is locked, unlock, reset to the default password. */
class StudentAccountController extends Controller
{
    /** The locked accounts, or the one of a student ID. */
    public function index(Request $request): JsonResponse
    {
        $code = StudentPortalAccount::normalizeCode((string) ($request->validate(['student_code' => ['nullable', 'string', 'max:30']])['student_code'] ?? ''));
        if ($code === '') {
            $accounts = StudentPortalAccount::query()->whereNotNull('locked_at')->latest('locked_at')->limit(100)->get();
        } else {
            abort_unless(Student::query()->whereRaw('lower(student_code) = ?', [$code])->exists(), 404, 'No student has this ID.');
            $accounts = collect([StudentPortalAccount::query()->where('student_code', $code)->first() ?? new StudentPortalAccount(['student_code' => $code])]);
        }

        return response()->json(['data' => $accounts->map($this->row(...))->values()]);
    }

    public function update(Request $request, string $code, StudentSignIn $signIn): JsonResponse
    {
        $data = $request->validate(['action' => ['required', Rule::in(['unlock', 'reset'])]]);
        $account = StudentPortalAccount::query()->where('student_code', StudentPortalAccount::normalizeCode($code))->firstOrFail();
        $signIn->unlock($account, $data['action'] === 'reset');

        return response()->json(['data' => $this->row($account)]);
    }

    private function row(StudentPortalAccount $account): array
    {
        return [
            'student_code' => $account->student_code,
            'own_password' => $account->password !== null,
            'failed_sign_ins' => (int) $account->failed_sign_ins,
            'locked' => $account->locked_at !== null,
            'last_login_at' => $account->last_login_at?->toIso8601String(),
            'exists' => $account->exists,
        ];
    }
}
