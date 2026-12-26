<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Models\Attendance\AcademicEvent;
use App\Services\Students\StudentSignIn;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Validation\Rule;

/**
 * /my-calendar: a student signs in with their ID and password (StudentSignIn) and sees the dates of their
 * own batch. Returns no name or other personal data, and only the dates AcademicEvent::shownToStudents allows.
 */
class PublicAcademicCalendarController extends Controller
{
    use SpeaksStudentLanguage;

    public function lookup(Request $request, StudentSignIn $signIn): JsonResponse
    {
        $data = $request->validate(['student_code' => ['required', 'string', 'max:30'], 'password' => ['required', 'string', 'max:100']]);
        [$result, $account] = $signIn->attempt($data['student_code'], $data['password']);
        if ($result !== StudentSignIn::OK) {
            return $this->refused($request, $result);
        }
        $account->forceFill(['last_login_at' => now()])->save();
        // The latest registration: a re-joiner follows their new batch.
        $student = $account->registrations()->with(['batch', 'shift'])->first();
        if (! $student?->batch) {
            return response()->json(['message' => $this->say($request, "Your record has no batch yet. Please ask the Registrar's Office.", 'ព័ត៌មានរបស់អ្នកមិនទាន់មានជំនាន់ទេ។ សូមទាក់ទងការិយាល័យសិក្សា។')], 404);
        }
        $study = $student->shift?->code === config('attendance.weekend_shift_code') ? 'weekend' : 'weekday';
        $events = AcademicEvent::query()->where('batch_id', $student->batch_id)->where('year_level', '>', 0)
            ->shownToStudents()->whereIn('study', ['', $study])
            ->orderBy('date')->orderBy('id')->get();

        return response()->json(['data' => [
            'batch' => $student->batch->code ?: $student->batch->name_en, 'study' => $study, 'events' => $events->map->toRow(),
            'default_password' => $account->password === null,
        ]]);
    }

    public function changePassword(Request $request, StudentSignIn $signIn): JsonResponse
    {
        $data = $request->validate([
            'student_code' => ['required', 'string', 'max:30'],
            'current_password' => ['required', 'string', 'max:100'],
            'password' => ['required', 'string', 'min:6', 'max:100', 'different:current_password', Rule::notIn([config('students.student_default_password')])],
        ], [
            'password.min' => $this->say($request, 'The new password needs at least 6 characters.', 'ពាក្យសម្ងាត់ថ្មីត្រូវមានយ៉ាងតិច ៦ តួ។'),
            'password.different' => $this->say($request, 'Choose a password different from the old one.', 'សូមជ្រើសរើសពាក្យសម្ងាត់ផ្សេងពីចាស់។'),
            'password.not_in' => $this->say($request, 'Choose a password different from the default one.', 'សូមកុំប្រើពាក្យសម្ងាត់ដើម។'),
        ]);
        [$result, $account] = $signIn->attempt($data['student_code'], $data['current_password']);
        if ($result !== StudentSignIn::OK) {
            return $this->refused($request, $result);
        }
        $signIn->change($account, $data['password']);

        return response()->json(['message' => $this->say($request, 'Password changed.', 'បានប្តូរពាក្យសម្ងាត់។')]);
    }

    private function refused(Request $request, string $result): JsonResponse
    {
        $message = $result === StudentSignIn::LOCKED
            ? $this->say($request, "This ID is locked after too many wrong passwords. Please ask the Registrar's Office to open it.", 'គណនីនេះត្រូវបានចាក់សោ ដោយសារវាយពាក្យសម្ងាត់ខុសច្រើនដង។ សូមទាក់ទងការិយាល័យសិក្សាដើម្បីបើកវិញ។')
            : $this->say($request, 'Student ID or password is incorrect.', 'អត្តលេខនិស្សិត ឬពាក្យសម្ងាត់មិនត្រឹមត្រូវទេ។');

        return response()->json(['message' => $message, 'errors' => ['student_code' => [$message]]], $result === StudentSignIn::LOCKED ? 423 : 422);
    }
}
