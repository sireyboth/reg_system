<?php

namespace App\Services\Letters;

use App\Models\Letter;
use Illuminate\Http\JsonResponse;
use RuntimeException;

/**
 * A business rule stopped a letter (a second one-time document, a Copy before the original is Done).
 * Renders as a 422 in the same shape as a validation error, plus the existing letter so the screen can
 * show its number and date and offer a Copy instead.
 */
class LetterRuleViolation extends RuntimeException
{
    public function __construct(string $message, public readonly string $reason, public readonly ?Letter $existing = null, public readonly bool $offerCopy = false)
    {
        parent::__construct($message);
    }

    public function render(): JsonResponse
    {
        return response()->json([
            'message' => $this->getMessage(),
            'errors' => ['letter_type' => [$this->getMessage()]],
            'code' => $this->reason,
            'existing' => $this->existing ? [
                'id' => $this->existing->id,
                'reference' => $this->existing->reference(),
                'letter_type' => $this->existing->letter_type,
                'status' => $this->existing->status,
                'issue_date' => ($this->existing->issue_date ?? $this->existing->created_at)?->toDateString(),
            ] : null,
            'offer_copy' => $this->offerCopy,
            'copy_type' => config('students.letters.copy_type'),
        ], 422);
    }
}
