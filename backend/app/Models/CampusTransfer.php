<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use App\Models\Scopes\CampusScope;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Database\Eloquent\Model;
use Illuminate\Database\Eloquent\Relations\BelongsTo;

/**
 * One move of a student from a campus of the school to another (see CampusMover). Not StudentTransfer,
 * which is a student who came from another school.
 *
 * registered_on is empty while the student has moved out and is not registered at the new campus yet.
 * year_level / semester = the semester they left; registered_year_level / registered_semester = the one they
 * continue in. planned_campus_id = the campus they first said (empty for a move made in one step).
 */
class CampusTransfer extends Model
{
    use BelongsToStudent;

    protected $guarded = ['id', 'created_at', 'updated_at'];

    protected function casts(): array
    {
        return [
            'year_level' => 'integer', 'semester' => 'integer', 'registered_year_level' => 'integer', 'registered_semester' => 'integer',
            'moved_on' => 'date:Y-m-d', 'registered_on' => 'date:Y-m-d', 'joined_class_ids' => 'array',
        ];
    }

    public function isWaiting(): bool
    {
        return $this->registered_on === null;
    }

    public function scopeWaiting(Builder $query): Builder
    {
        return $query->whereNull('registered_on');
    }

    public function scopeCompleted(Builder $query): Builder
    {
        return $query->whereNotNull('registered_on');
    }

    /** The old campus must still see who left, so the campus limit is on the transfer (visibleTo), not the student. */
    public function student(): BelongsTo
    {
        return $this->belongsTo(Student::class)->withTrashed()->withoutGlobalScope(CampusScope::class);
    }

    public function fromCampus(): BelongsTo
    {
        return $this->belongsTo(Campus::class, 'from_campus_id');
    }

    public function toCampus(): BelongsTo
    {
        return $this->belongsTo(Campus::class, 'to_campus_id');
    }

    public function plannedCampus(): BelongsTo
    {
        return $this->belongsTo(Campus::class, 'planned_campus_id');
    }

    public function fromShift(): BelongsTo
    {
        return $this->belongsTo(Shift::class, 'from_shift_id');
    }

    public function toShift(): BelongsTo
    {
        return $this->belongsTo(Shift::class, 'to_shift_id');
    }

    public function createdBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'created_by');
    }

    public function registeredBy(): BelongsTo
    {
        return $this->belongsTo(User::class, 'registered_by');
    }

    /**
     * The campus of each semester of a student. The student holds only today's campus; a semester before a
     * transfer belongs to the campus that transfer left. A student still waiting has not changed campus.
     *
     * @return array<int, array{campus: ?string, from: ?string}> semester record id => campus, and the campus left in that semester
     */
    public static function campusesOf(Student $student): array
    {
        $termOrder = fn (StudentTermRecord $term) => $term->year_level * 10 + $term->semester;
        $moveOrder = fn (CampusTransfer $t) => $t->registered_year_level * 10 + $t->registered_semester;
        $moves = $student->campusTransfers->reject(fn (CampusTransfer $t) => $t->isWaiting());
        $name = fn (?Campus $campus) => $campus?->code ?: $campus?->name_en;

        return $student->termRecords->mapWithKeys(fn (StudentTermRecord $term) => [$term->id => [
            'campus' => $name($moves->first(fn ($t) => $moveOrder($t) > $termOrder($term))?->fromCampus ?? $student->campus),
            // Moved twice in one semester: the last move is the one that shows.
            'from' => $name($moves->last(fn ($t) => $moveOrder($t) === $termOrder($term))?->fromCampus),
        ]])->all();
    }

    /** Transfers out of or into one of the user's campuses. */
    public function scopeVisibleTo(Builder $query, User $user): Builder
    {
        $ids = $user->campusIds();

        return $query->when($ids !== null, fn ($q) => $q->where(fn ($w) => $w->whereIn('from_campus_id', $ids)->orWhereIn('to_campus_id', $ids)));
    }
}
