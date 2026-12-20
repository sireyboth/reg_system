<?php

namespace App\Services\DigitalDocs;

use App\Models\Student;
use App\Models\StudentContract;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;
use Symfony\Component\HttpFoundation\StreamedResponse;

/**
 * Making student contracts and serving their score record attachment. The attachment is a private
 * paper on the same disk as the Digital Docs requests (config students.docs_disk: the bucket in
 * production, the private `local` disk in development).
 */
class StudentContracts
{
    /**
     * Copies who the student is right now onto the contract, so the printed paper never changes when
     * the student record is corrected later.
     */
    public static function snapshot(Student $student): array
    {
        $student->loadMissing(['major', 'batch', 'campus', 'shift']);
        $lookup = fn ($model) => $model ? ['code' => $model->code, 'name_en' => $model->name_en, 'name_kh' => $model->name_kh] : null;

        return [
            'student_code' => $student->student_code,
            'name_kh' => $student->name_kh,
            'name_en' => $student->name_en,
            'gender' => $student->gender,
            'date_of_birth' => $student->date_of_birth?->toDateString(),
            'major' => $lookup($student->major),
            'batch' => $lookup($student->batch),
            'campus' => $lookup($student->campus),
            'shift' => $lookup($student->shift),
        ];
    }

    /**
     * Saves the score record (if any), then the contract. Returns null when the student ID already has a
     * contract and this is not marked as a special case.
     *
     * @param  array{academic_year_id: int, year_level: int, semester: int, phone: string, contract_date: string, acknowledgement: string, promise: string, special_reason: ?string}  $data
     *
     * @throws \RuntimeException when the attachment could not be stored
     */
    public function create(Student $student, array $data, ?UploadedFile $file, int $userId): ?StudentContract
    {
        // One save at a time per student ID, so two clicks cannot both pass the "already has one" check.
        try {
            return Cache::lock('student-contract:'.mb_strtolower($student->student_code), 60)
                ->block(15, fn () => $this->store($student, $data, $file, $userId));
        } catch (LockTimeoutException) {
            throw new \RuntimeException('Another contract for this student is still being saved.');
        }
    }

    private function store(Student $student, array $data, ?UploadedFile $file, int $userId): ?StudentContract
    {
        $special = filled($data['special_reason'] ?? null);
        if (! $special && StudentContract::query()->forStudentCode($student->student_code)->exists()) {
            return null;
        }

        $path = $file ? $this->storeFile($file) : null;

        try {
            return DB::transaction(function () use ($student, $data, $file, $path, $special, $userId) {
                $contract = StudentContract::create([
                    'student_id' => $student->id,
                    'academic_year_id' => $data['academic_year_id'],
                    'year_level' => $data['year_level'],
                    'semester' => $data['semester'],
                    'phone' => $data['phone'],
                    'contract_date' => $data['contract_date'],
                    'acknowledgement' => $data['acknowledgement'],
                    'promise' => $data['promise'],
                    'snapshot' => self::snapshot($student),
                    'attachment_path' => $path,
                    'attachment_name' => $file ? Str::limit($file->getClientOriginalName(), 200, '') : null,
                    'attachment_mime' => $file?->getMimeType(),
                    'attachment_size' => $file?->getSize(),
                    'is_special' => $special,
                    'special_reason' => $special ? $data['special_reason'] : null,
                    'created_by' => $userId,
                ]);
                $contract->assignReference();

                return $contract;
            });
        } catch (\Throwable $e) {
            // The database did not keep the contract: remove the file so it is not left in the bucket.
            if ($path) {
                StudentRequests::disk()->delete($path);
            }
            throw $e;
        }
    }

    /** Deletes the contract, then its file. A file that fails to delete is reported, not left silently. */
    public function delete(StudentContract $contract): void
    {
        $path = $contract->attachment_path;
        $contract->delete();

        if ($path && ! StudentRequests::disk()->delete($path)) {
            report(new \RuntimeException("Contract attachment {$path} could not be deleted."));
        }
    }

    public function attachmentResponse(StudentContract $contract): StreamedResponse
    {
        $disk = StudentRequests::disk();
        abort_unless($contract->attachment_path && $disk->exists($contract->attachment_path), 404, 'The attachment was not found.');

        return $disk->response($contract->attachment_path, $contract->attachment_name, [
            'Content-Type' => $contract->attachment_mime,
            'Cache-Control' => 'private, no-store',
            'X-Content-Type-Options' => 'nosniff',
        ]);
    }

    private function storeFile(UploadedFile $file): string
    {
        // Random file name: nothing about the student can be read from it, and nothing is overwritten.
        $extension = match ($file->getMimeType()) {
            'application/pdf' => 'pdf',
            'image/png' => 'png',
            default => 'jpg',
        };
        $disk = config('students.docs_disk');
        $path = $file->storeAs('student-contracts/'.now()->format('Y/m'), Str::random(40).'.'.$extension, $disk);

        // The disks do not throw ('throw' => false): a failed write returns false.
        if (! $path) {
            report(new \RuntimeException('Contract attachment could not be written to disk "'.$disk.'".'));
            throw new \RuntimeException('The score record could not be saved.');
        }

        return $path;
    }
}
