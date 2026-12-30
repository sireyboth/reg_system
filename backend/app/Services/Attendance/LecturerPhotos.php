<?php

namespace App\Services\Attendance;

use App\Models\Exam\Lecturer;
use App\Services\Students\StudentPhotos;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Str;

/** Lecturers' own photos. Kept on the same disk as student photos (the bucket in production). */
class LecturerPhotos
{
    public static function url(Lecturer $lecturer): ?string
    {
        return StudentPhotos::url($lecturer->photo_path);
    }

    /** Saves the new photo and only then deletes the old one. False = not saved, the old photo stays. */
    public function store(Lecturer $lecturer, UploadedFile $file): bool
    {
        $old = $lecturer->photo_path;
        $extension = $file->guessExtension() === 'png' ? 'png' : 'jpg';
        // Random name: the address cannot be guessed. The disks do not throw: a failed write returns false.
        $path = $file->storeAs('lecturer-photos', Str::random(40).'.'.$extension, StudentPhotos::diskName());
        if (! $path) {
            report(new \RuntimeException('Lecturer photo could not be written to disk "'.StudentPhotos::diskName().'".'));

            return false;
        }

        try {
            $lecturer->forceFill(['photo_path' => $path])->save();
        } catch (\Throwable $e) {
            StudentPhotos::disk()->delete($path); // no orphan in the bucket
            throw $e;
        }
        if ($old) {
            StudentPhotos::disk()->delete($old);
        }

        return true;
    }
}
