<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AttendanceDevice;
use App\Models\Exam\Lecturer;
use App\Models\StudentPortalAccount;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Attendance setup for the registrar: staff who also teach (their own user account linked to a lecturer), and
 * removing a student's phone link when they change phone.
 */
class AttendanceSettingsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        $own = User::query()->where('email', 'like', '%@lecturer.invalid')->pluck('id')->flip();

        return response()->json(['data' => [
            'shift_times' => config('attendance.shift_times'),
            'lecturers' => Lecturer::query()->ordered()->get(['id', 'code', 'name_en', 'name_kh', 'user_id'])->map(fn ($l) => [
                'own_account' => isset($own[$l->user_id]),
                'id' => $l->id, 'code' => $l->code, 'name' => $l->name_en, 'name_kh' => $l->name_kh, 'user_id' => $l->user_id,
            ])->all(),
            'users' => User::query()->where('email', 'not like', '%@lecturer.invalid')->orderBy('name')->get(['id', 'name', 'email'])->map(fn ($u) => ['id' => $u->id, 'label' => "{$u->name} ({$u->email})"])->all(),
        ]]);
    }

    /** Link a lecturer to the user account they sign in with (or unlink with user_id = null). */
    public function linkLecturer(Request $request, Lecturer $lecturer): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['nullable', 'integer', Rule::exists('users', 'id'), Rule::unique('lecturers', 'user_id')->ignore($lecturer->id)],
        ], ['user_id.unique' => 'This user is already linked to another lecturer.']);
        abort_if(LecturerAccounts::isLecturerAccount(User::query()->find($lecturer->user_id)), 422, 'This lecturer already has their own account.');
        $lecturer->update(['user_id' => $data['user_id'] ?? null]);

        return $this->show($request);
    }

    /** Is this student ID linked to a phone? */
    public function device(Request $request, string $code): JsonResponse
    {
        $device = AttendanceDevice::query()->where('student_code', StudentPortalAccount::normalizeCode($code))->first();

        return response()->json(['data' => $device ? [
            'student_code' => $code,
            'device_label' => $device->device_label,
            'linked_at' => $device->linked_at->toIso8601String(),
            'last_used_at' => $device->last_used_at?->toIso8601String(),
        ] : null]);
    }

    /** Remove the phone link: the next phone the student signs in on becomes their phone. */
    public function unlinkDevice(Request $request, string $code): JsonResponse
    {
        AttendanceDevice::query()->where('student_code', StudentPortalAccount::normalizeCode($code))->delete();

        return response()->json(null, 204);
    }
}
