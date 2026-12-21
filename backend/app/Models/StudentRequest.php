<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * A request a student sent from the Digital Docs portal (Drop Out, Long Leave). Staff approve or reject
 * it and type the name of who approved. Changes are written to the student's Change log (BelongsToStudent).
 *
 * Approving does NOT change the student's semester status: the registrar still records the drop out /
 * leave on the student as usual. This only keeps the signed request and the decision.
 */
class StudentRequest extends Model
{
    use BelongsToStudent;

    /** type => [reference prefix, English label, Khmer label] */
    public const TYPES = [
        'drop_out' => ['DO', 'Drop Out', 'ពាក្យសុំឈប់សិក្សា'],
        'long_leave' => ['LL', 'Long Leave Request', 'ពាក្យសុំច្បាប់ឈប់សម្រាករយៈពេលវែង'],
    ];

    /**
     * Long Leave: the return date must be at least this many days after the request date (registrar's
     * rule, 2026-12-20). No longest leave.
     */
    public const LONG_LEAVE_MIN_DAYS = 2;

    public const STATUS_PENDING = 'pending';
    public const STATUS_APPROVED = 'approved';
    public const STATUS_REJECTED = 'rejected';
    public const STATUSES = [self::STATUS_PENDING, self::STATUS_APPROVED, self::STATUS_REJECTED];

    /** Attachment: a scan or photo of the signed paper. 5 MB is plenty for a phone photo or a PDF scan. */
    public const ATTACHMENT_RULES = ['required', 'file', 'mimes:pdf,jpg,jpeg,png', 'mimetypes:application/pdf,image/jpeg,image/png', 'max:5120'];

    protected $fillable = [
        'type', 'student_id', 'portal_account_id', 'phone', 'request_date', 'return_date', 'reason',
        'attachment_path', 'attachment_name', 'attachment_mime', 'attachment_size', 'acknowledged_at',
        'status', 'decided_by_name', 'decided_by', 'decided_at', 'decision_note',
    ];

    /** The QR token is a secret link: never written to the audit log. */
    protected $hidden = ['public_token'];

    protected function casts(): array
    {
        return [
            'request_date' => 'date',
            'return_date' => 'date',
            'acknowledged_at' => 'datetime',
            'decided_at' => 'datetime',
            'attachment_size' => 'integer',
        ];
    }

    public function decider(): BelongsTo
    {
        return $this->belongsTo(User::class, 'decided_by');
    }

    public function typeLabel(): string
    {
        return self::TYPES[$this->type][1] ?? $this->type;
    }

    /** "DO-2026-00012": readable number for the student and staff, made from the row id once it exists. */
    public function assignReference(): void
    {
        $prefix = self::TYPES[$this->type][0] ?? 'RQ';
        $this->reference = sprintf('%s-%s-%05d', $prefix, $this->created_at?->format('Y') ?? now()->format('Y'), $this->id);
        $this->saveQuietly();
    }
}
