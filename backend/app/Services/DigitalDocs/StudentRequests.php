<?php

namespace App\Services\DigitalDocs;

use App\Models\Student;
use App\Models\StudentPortalAccount;
use App\Models\StudentRequest;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Saving Digital Docs requests and serving their attachments.
 *
 * Attachments are private papers (config students.docs_disk, never a public disk). They are only
 * ever sent through the API: to staff with the Digital Docs permission, or to the signed-in student
 * who sent them.
 */
class StudentRequests
{
    public static function disk(): FilesystemAdapter
    {
        return Storage::disk(config('students.docs_disk'));
    }

    /**
     * Saves the attachment, then the request. Returns null when the same registration already has a
     * pending request of this type (one open request at a time: a double tap, or the student sending
     * again while staff have not decided yet).
     *
     * @param  array{type: string, phone: string, request_date: string, return_date: ?string, reason: string}  $data
     *
     * @throws \RuntimeException when the attachment could not be stored
     */
    public function submit(StudentPortalAccount $account, Student $student, array $data, UploadedFile $file): ?StudentRequest
    {
        // One submit at a time per registration and type, so two at once cannot both pass the check below.
        try {
            return Cache::lock("student-request:{$student->id}:{$data['type']}", 60)
                ->block(15, fn () => $this->create($account, $student, $data, $file));
        } catch (LockTimeoutException) {
            throw new \RuntimeException('Another request for this student is still being saved.');
        }
    }

    private function create(StudentPortalAccount $account, Student $student, array $data, UploadedFile $file): ?StudentRequest
    {
        $pending = StudentRequest::query()
            ->where('student_id', $student->id)
            ->where('type', $data['type'])
            ->where('status', StudentRequest::STATUS_PENDING)
            ->exists();
        if ($pending) {
            return null;
        }

        // Random file name: nothing about the student can be read from it, and nothing is overwritten.
        $extension = match ($file->getMimeType()) {
            'application/pdf' => 'pdf',
            'image/png' => 'png',
            default => 'jpg',
        };
        $path = $file->storeAs('student-requests/'.now()->format('Y/m'), Str::random(40).'.'.$extension, config('students.docs_disk'));

        // The disks do not throw ('throw' => false): a failed write returns false.
        if (! $path) {
            report(new \RuntimeException('Request attachment could not be written to disk "'.config('students.docs_disk').'".'));
            throw new \RuntimeException('The attachment could not be saved.');
        }

        try {
            return DB::transaction(function () use ($account, $student, $data, $file, $path) {
                $request = new StudentRequest([
                    'type' => $data['type'],
                    'student_id' => $student->id,
                    'portal_account_id' => $account->id,
                    'phone' => $data['phone'],
                    'request_date' => $data['request_date'],
                    'return_date' => $data['return_date'],
                    'reason' => $data['reason'],
                    'attachment_path' => $path,
                    'attachment_name' => Str::limit($file->getClientOriginalName(), 200, ''),
                    'attachment_mime' => $file->getMimeType(),
                    'attachment_size' => $file->getSize(),
                    'acknowledged_at' => now(),
                    'status' => StudentRequest::STATUS_PENDING,
                ]);
                $request->forceFill(['public_token' => Str::random(40)])->save();
                $request->assignReference();

                return $request;
            });
        } catch (\Throwable $e) {
            // The database did not keep the request: remove the file so it is not left in the bucket.
            self::disk()->delete($path);
            throw $e;
        }
    }

    /** The attachment, shown in the browser (inline) rather than downloaded. */
    public function attachmentResponse(StudentRequest $request): StreamedResponse
    {
        $disk = self::disk();
        abort_unless($disk->exists($request->attachment_path), 404, 'The attachment was not found.');

        return $disk->response($request->attachment_path, $request->attachment_name, [
            'Content-Type' => $request->attachment_mime,
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }
}
