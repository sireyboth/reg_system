<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AttendanceDevice;
use App\Models\Campus;
use App\Models\Exam\Lecturer;
use App\Models\User;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * Attendance setup for the registrar: where each campus is (scans count only inside it), which user
 * account each lecturer signs in with, and removing a student's phone link when they change phone.
 */
class AttendanceSettingsController extends Controller
{
    public function show(Request $request): JsonResponse
    {
        return response()->json(['data' => [
            'default_radius_m' => (int) config('attendance.campus_radius_m'),
            'campuses' => Campus::query()->ordered()->get()->map(fn (Campus $c) => [
                'id' => $c->id,
                'label' => $c->name_en,
                'latitude' => $c->latitude === null ? null : (float) $c->latitude,
                'longitude' => $c->longitude === null ? null : (float) $c->longitude,
                'radius_m' => $c->attendance_radius_m,
            ])->all(),
            'lecturers' => Lecturer::query()->ordered()->get(['id', 'code', 'name_en', 'name_kh', 'user_id'])->map(fn ($l) => [
                'id' => $l->id, 'code' => $l->code, 'name' => $l->name_en, 'name_kh' => $l->name_kh, 'user_id' => $l->user_id,
            ])->all(),
            'users' => User::query()->orderBy('name')->get(['id', 'name', 'email'])->map(fn ($u) => ['id' => $u->id, 'label' => "{$u->name} ({$u->email})"])->all(),
        ]]);
    }

    public function updateCampus(Request $request, Campus $campus): JsonResponse
    {
        $data = $request->validate([
            'latitude' => ['nullable', 'numeric', 'between:-90,90', 'required_with:longitude'],
            'longitude' => ['nullable', 'numeric', 'between:-180,180', 'required_with:latitude'],
            'radius_m' => ['nullable', 'integer', 'between:20,2000'],
        ]);
        $campus->update(['latitude' => $data['latitude'] ?? null, 'longitude' => $data['longitude'] ?? null, 'attendance_radius_m' => $data['radius_m'] ?? null]);

        return $this->show($request);
    }

    /** Link a lecturer to the user account they sign in with (or unlink with user_id = null). */
    public function linkLecturer(Request $request, Lecturer $lecturer): JsonResponse
    {
        $data = $request->validate([
            'user_id' => ['nullable', 'integer', Rule::exists('users', 'id'), Rule::unique('lecturers', 'user_id')->ignore($lecturer->id)],
        ], ['user_id.unique' => 'This user is already linked to another lecturer.']);
        $lecturer->update(['user_id' => $data['user_id'] ?? null]);

        return $this->show($request);
    }

    /** Is this student ID linked to a phone? */
    public function device(Request $request, string $code): JsonResponse
    {
        $device = AttendanceDevice::query()->where('student_code', mb_strtolower(trim($code)))->first();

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
        AttendanceDevice::query()->where('student_code', mb_strtolower(trim($code)))->delete();

        return response()->json(null, 204);
    }
}
