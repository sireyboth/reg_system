<?php

namespace App\Services\Students;

use App\Models\Student;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Storage;
use Illuminate\Support\Str;

/**
 * ID card photos. One photo per student ID: a student registered twice (for example a second major)
 * has several rows with the same student_code, and they all share the photo.
 */
class StudentPhotos
{
    public const DISK = 'public';

    public static function url(?string $path): ?string
    {
        // asset() follows the host the request came in on (APP_URL is often not the dev server's port).
        return $path ? asset('storage/'.$path) : null;
    }

    public function store(Student $student, UploadedFile $file): string
    {
        $old = Student::withTrashed()->where('student_code', $student->student_code)
            ->whereNotNull('photo_path')->pluck('photo_path')->unique();

        // Random name: the public URL cannot be guessed from the student ID.
        $extension = $file->guessExtension() === 'png' ? 'png' : 'jpg';
        $path = $file->storeAs('student-photos', Str::random(40).'.'.$extension, self::DISK);

        Student::withTrashed()->where('student_code', $student->student_code)
            ->update(['photo_path' => $path, 'photo_uploaded_at' => now()]);

        Storage::disk(self::DISK)->delete($old->all());

        return $path;
    }

    public function remove(Student $student): void
    {
        $old = Student::withTrashed()->where('student_code', $student->student_code)
            ->whereNotNull('photo_path')->pluck('photo_path')->unique();

        Student::withTrashed()->where('student_code', $student->student_code)
            ->update(['photo_path' => null, 'photo_uploaded_at' => null]);

        Storage::disk(self::DISK)->delete($old->all());
    }
}
