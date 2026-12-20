<?php

namespace App\Http\Controllers\DigitalDocs;

use App\Http\Controllers\Concerns\SpeaksStudentLanguage;
use App\Http\Controllers\Controller;
use App\Models\StudentRequest;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/**
 * What a Digital Docs request's QR code opens: whether the request is genuine and its status, so the
 * office (or the student) can check a printed or screenshotted request. The 40-character token cannot
 * be guessed. Only the request's facts are shown: no reason, phone or attachment.
 */
class PublicRequestCheckController extends Controller
{
    use SpeaksStudentLanguage;

    public function show(Request $request, string $token): JsonResponse
    {
        $studentRequest = StudentRequest::query()
            ->where('public_token', $token)
            ->with(['student' => fn ($q) => $q->withTrashed()->with(['major:id,name_en,name_kh', 'batch:id,code,name_en,name_kh'])])
            ->first();
        abort_unless($studentRequest, 404, $this->say($request, 'This request could not be found.', 'រកមិនឃើញពាក្យស្នើសុំនេះទេ។'));

        [, $labelEn, $labelKm] = StudentRequest::TYPES[$studentRequest->type];
        $student = $studentRequest->student;

        return response()->json(['data' => [
            'reference' => $studentRequest->reference,
            'type' => $studentRequest->type,
            'type_label' => ['en' => $labelEn, 'km' => $labelKm],
            'status' => $studentRequest->status,
            'request_date' => $studentRequest->request_date?->toDateString(),
            'return_date' => $studentRequest->return_date?->toDateString(),
            'submitted_at' => $studentRequest->created_at?->toIso8601String(),
            'decided_at' => $studentRequest->decided_at?->toIso8601String(),
            'decided_by_name' => $studentRequest->decided_by_name,
            'student' => [
                'student_code' => $student->student_code,
                'name_en' => $student->name_en,
                'name_kh' => $student->name_kh,
                'major' => $student->major?->only(['name_en', 'name_kh']),
                'batch' => $student->batch ? ($student->batch->code ?: $student->batch->name_en) : null,
            ],
        ]]);
    }
}
