<?php

namespace App\Models;

use App\Models\Concerns\RecordsActivity;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A request to reissue a Done one-time letter (lost, damaged, mistake). Kept for good: who asked, who approved
 * or rejected it, when and why. Approval creates the new letter (new_letter_id).
 */
class LetterReissueRequest extends Model
{
    use RecordsActivity;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return ['requested_at' => 'datetime', 'decided_at' => 'datetime'];
    }

    // Logged against the student, like the letter itself.
    protected function activitySubject(): Model
    {
        $letter = Letter::withoutGlobalScopes()->find($this->letter_id);

        return $letter?->student ?? $letter ?? $this;
    }

    protected function activityContext(): array
    {
        $letter = Letter::withoutGlobalScopes()->find($this->letter_id);

        return ['letter' => $letter?->reference()];
    }

    public function letter(): BelongsTo
    {
        return $this->belongsTo(Letter::class)->withoutGlobalScopes();
    }

    public function newLetter(): BelongsTo
    {
        return $this->belongsTo(Letter::class, 'new_letter_id')->withoutGlobalScopes();
    }

    public function requestedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'requested_by');
    }

    public function decidedBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by');
    }
}
