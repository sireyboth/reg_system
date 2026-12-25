<?php

namespace App\Services\Students;

use App\Models\ActivityLog;
use App\Models\Student;
use App\Services\IdCards\CardOutput;
use Illuminate\Contracts\Cache\LockTimeoutException;
use Illuminate\Filesystem\FilesystemAdapter;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * ID card photos. One photo per student ID: a student registered twice (for example a second major)
 * has several rows with the same student_code, and they all share the photo.
 *
 * The disk is config('students.photo_disk'): the local `public` disk in development, the Laravel Cloud
 * bucket in production (a server's own disk is wiped on every deploy).
 */
class StudentPhotos
{
    public static function diskName(): string
    {
        return config('students.photo_disk');
    }

    public static function disk(): FilesystemAdapter
    {
        return Storage::disk(self::diskName());
    }

    public static function url(?string $path): ?string
    {
        if (! $path) {
            return null;
        }

        $config = config('filesystems.disks.'.self::diskName(), []);

        // Local public disk: asset() follows the host the request came in on (APP_URL is often not the dev server's port).
        if (($config['driver'] ?? null) === 'local' && ($config['visibility'] ?? null) === 'public') {
            return asset('storage/'.$path);
        }

        // Bucket: a signed link that expires, so the bucket can stay private (these are students' faces).
        return self::disk()->temporaryUrl($path, now()->addMinutes(config('students.photo_url_minutes')));
    }

    /**
     * Saves the new photo and only then deletes the old one. Returns the new path, or null when the
     * photo could not be saved (the old photo is then kept); the caller tells the user to try again.
     */
    public function store(Student $student, UploadedFile $file): ?string
    {
        // One upload at a time per student ID. Two at once (a double tap, or the student on two phones)
        // would each delete only the photo they saw before, leaving the other's file in the bucket forever.
        try {
            return Cache::lock('student-photo:'.$student->student_code, 60)
                ->block(20, fn () => $this->replace($student, $file));
        } catch (LockTimeoutException) {
            return null;
        }
    }

    private function replace(Student $student, UploadedFile $file): ?string
    {
        $old = Student::withTrashed()->where('student_code', $student->student_code)
            ->whereNotNull('photo_path')->pluck('photo_path')->unique();

        // Random name: the public URL cannot be guessed from the student ID.
        $extension = $file->guessExtension() === 'png' ? 'png' : 'jpg';
        $path = $file->storeAs('student-photos', Str::random(40).'.'.$extension, self::diskName());

        // The disks do not throw ('throw' => false): a failed write returns false. Stop here rather than
        // save a broken path and delete the student's old photo.
        if (! $path) {
            report(new \RuntimeException('Student photo could not be written to disk "'.self::diskName().'".'));

            return null;
        }

        try {
            Student::withTrashed()->where('student_code', $student->student_code)
                // A new photo means a new card: the student may download it again (one download per photo), and staff may print it.
                ->update(['photo_path' => $path, 'photo_uploaded_at' => now(), 'card_downloaded_at' => null, ...CardOutput::CLEARED]);
        } catch (\Throwable $e) {
            // The database did not take it: remove the new file so the bucket keeps no orphan.
            self::disk()->delete($path);
            throw $e;
        }

        self::disk()->delete($old->all());
        // Not the file path: its random name is what keeps the public photo URL unguessable.
        // No signed-in user = the student uploaded it on the public ID photo page.
        ActivityLog::record($student, 'StudentPhoto', null, $old->isEmpty() ? 'created' : 'updated');

        return $path;
    }

    public function remove(Student $student): void
    {
        $old = Student::withTrashed()->where('student_code', $student->student_code)
            ->whereNotNull('photo_path')->pluck('photo_path')->unique();

        Student::withTrashed()->where('student_code', $student->student_code)
            ->update(['photo_path' => null, 'photo_uploaded_at' => null, 'card_downloaded_at' => null, ...CardOutput::CLEARED]);

        self::disk()->delete($old->all());
        ActivityLog::record($student, 'StudentPhoto', null, 'deleted');
    }
}
