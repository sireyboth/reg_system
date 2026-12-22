<?php

namespace App\Models;

use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/** One attempt at one subject slot of a certificate record. See the migration for how retakes work. */
class CertificateSubjectResult extends Model
{
    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'semester_no' => 'integer',
            'position' => 'integer',
            'credits' => 'float',
            'score' => 'float',
            'grade_point' => 'float',
            'is_special' => 'boolean',
        ];
    }

    public function record(): BelongsTo
    {
        return $this->belongsTo(CertificateRecord::class, 'certificate_record_id');
    }
}
