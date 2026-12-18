<?php

namespace App\Services\Letters;

use App\Models\CertificateRecord;
use App\Models\Letter;
use App\Models\LetterReissueRequest;
use App\Models\User;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\ValidationException;

/**
 * Reissue of a one-time document (see LetterRules). Asking takes no number: the letter just becomes
 * "Reissue pending". A second person with the approve permission then approves (new letter, new number, new snapshot from the certificate record;
 * the old one becomes Replaced) or rejects (the old letter goes back to Done, the reason is kept).
 */
class LetterReissue
{
    public function __construct(private LetterRules $rules, private LetterIssuer $issuer) {}

    public function request(Letter $letter, string $reason, ?string $note, User $user): LetterReissueRequest
    {
        return DB::transaction(function () use ($letter, $reason, $note, $user) {
            // Lock the row so two clicks cannot open two requests.
            $letter = Letter::withoutGlobalScopes()->whereKey($letter->id)->lockForUpdate()->firstOrFail();

            if (! $this->rules->isOneTime($letter->letter_type)) {
                throw ValidationException::withMessages(['letter' => ['Only Foundation, Pro. Certificate and Original Certificate letters can be reissued.']]);
            }
            if ($letter->status !== 'done') {
                throw ValidationException::withMessages(['letter' => ['A reissue can only be requested for a Done letter.']]);
            }

            $request = LetterReissueRequest::create([
                'letter_id' => $letter->id, 'reason' => $reason, 'note' => $note, 'status' => 'pending',
                'requested_by' => $user->id, 'requested_at' => now(),
            ]);
            $letter->update(['status' => 'reissue_pending', 'updated_by' => $user->id]);

            return $request;
        });
    }

    public function approve(LetterReissueRequest $request, User $approver): Letter
    {
        return DB::transaction(function () use ($request, $approver) {
            $request = $this->lockedPending($request);
            if ($request->requested_by === $approver->id) {
                throw ValidationException::withMessages(['request' => ['You cannot approve your own reissue request. Ask someone else with this permission.']]);
            }

            $old = Letter::withoutGlobalScopes()->whereKey($request->letter_id)->lockForUpdate()->firstOrFail();
            // The old letter stops counting as the student's one-time document before the new one is checked.
            $old->update(['status' => 'replaced', 'updated_by' => $approver->id]);

            $new = $this->issuer->issue([
                'letter_type' => $old->letter_type, 'copy_of_type' => $old->copy_of_type, 'certificate_record_id' => $old->certificate_record_id,
                'recipient' => $old->recipient, 'subject' => $old->subject, 'urgent' => $old->urgent, 'language' => $old->language,
                'signer_position' => $old->signer_position, 'signer_name' => $old->signer_name,
                'campus_id' => $old->campus_id, 'note' => $old->note,
            ], $old->certificate_record_id ? CertificateRecord::withTrashed()->find($old->certificate_record_id) : null, $approver->id, $old);

            $request->update(['status' => 'approved', 'decided_by' => $approver->id, 'decided_at' => now(), 'new_letter_id' => $new->id]);

            return $new;
        });
    }

    public function reject(LetterReissueRequest $request, User $approver, string $reason): void
    {
        DB::transaction(function () use ($request, $approver, $reason) {
            $request = $this->lockedPending($request);
            $request->update(['status' => 'rejected', 'decided_by' => $approver->id, 'decided_at' => now(), 'rejection_reason' => $reason]);
            Letter::withoutGlobalScopes()->whereKey($request->letter_id)->firstOrFail()->update(['status' => 'done', 'updated_by' => $approver->id]);
        });
    }

    private function lockedPending(LetterReissueRequest $request): LetterReissueRequest
    {
        $locked = LetterReissueRequest::whereKey($request->id)->lockForUpdate()->firstOrFail();
        if ($locked->status !== 'pending') {
            throw ValidationException::withMessages(['request' => ['This request has already been decided.']]);
        }

        return $locked;
    }
}
