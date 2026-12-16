<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One subject a student retakes or adds, in one year + semester (see config students.retake_types). */
class StudentRetake extends Model
{
    use BelongsToStudent;

    protected $fillable = ['type', 'year_level', 'semester', 'subject', 'with_batch_id', 'note', 'created_by', 'updated_by'];

    protected function casts(): array
    {
        return ['year_level' => 'integer', 'semester' => 'integer'];
    }

    public function withBatch(): BelongsTo
    {
        return $this->belongsTo(Batch::class, 'with_batch_id');
    }

    /** Subject names are compared without case or extra spaces: "principles  of marketing" = "Principles of Marketing". */
    public static function normalizeSubject(?string $subject): ?string
    {
        $subject = trim(preg_replace('/\s+/u', ' ', (string) $subject));

        return $subject === '' ? null : $subject;
    }
}
