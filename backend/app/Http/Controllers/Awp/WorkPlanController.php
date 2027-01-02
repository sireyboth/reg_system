<?php

namespace App\Http\Controllers\Awp;

use App\Http\Controllers\Controller;
use App\Models\Awp\AwpActivity;
use App\Models\Awp\AwpFocal;
use App\Models\Permission;
use App\Models\Role;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use App\Services\Awp\WorkPlan;
use App\Services\Awp\WorkPlanTransfer;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Illuminate\Validation\ValidationException;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/**
 * REG-AWP. Everyone with awp.view reads the whole plan; a row is changed only by a member of its unit
 * or its focal person (or an Administrator), whichever page the request comes from.
 */
class WorkPlanController extends Controller
{
    public function __construct(private WorkPlan $plan) {}

    public function index(Request $request): JsonResponse
    {
        $data = $request->validate(['year' => ['required', 'integer', 'between:2000,2100'], 'unit' => ['nullable', Rule::in(array_keys(config('awp.units')))]]);

        $unit = isset($data['unit']) ? (int) $data['unit'] : null;

        return response()->json([
            'data' => $this->plan->rows((int) $data['year'], $unit, $this->today()),
            // Work of other units given to this unit's people; shown apart, at the bottom of its page.
            'assigned' => $unit ? $this->plan->assignedFromOtherUnits((int) $data['year'], $unit, $this->today()) : [],
        ]);
    }

    /** Priority, status or a date changed straight from the table, without opening the whole row. */
    public function quick(Request $request, AwpActivity $activity): JsonResponse
    {
        $this->requireUnit($request, $activity->unit);
        abort_unless($activity->isCounted(), 422, 'A heading takes its figures from the activities under it.');
        $data = $request->validate([
            'priority' => ['sometimes', 'required', Rule::in(config('awp.priorities'))],
            'status' => ['sometimes', 'required', Rule::in(array_keys(config('awp.statuses')))],
            'start_date' => ['sometimes', 'required', 'date_format:Y-m-d'],
            'due_date' => ['sometimes', 'required', 'date_format:Y-m-d'],
            'duration_days' => ['sometimes', 'required', 'integer', 'between:0,1500'],
        ]);
        // The plan stores the number of days; the model works the due date out from it.
        if (isset($data['due_date'])) {
            $start = $data['start_date'] ?? $activity->start_date;
            $days = $start ? (int) CarbonImmutable::parse($start)->diffInDays(CarbonImmutable::parse($data['due_date']), false) : -1;
            if ($days < 0 || $days > 1500) {
                throw ValidationException::withMessages(['due_date' => ['The due date must be on or after the start date.']]);
            }
            $data['duration_days'] = $days;
            unset($data['due_date']);
        }
        $activity->update($data);

        return response()->json(['data' => ['id' => $activity->id]]);
    }

    public function summary(Request $request): JsonResponse
    {
        $data = $request->validate(['year' => ['required', 'integer', 'between:2000,2100']]);

        return response()->json(['data' => $this->plan->summary((int) $data['year'], $this->today())]);
    }

    /** The reminder's list: members and focal persons see their units, everyone else who may read the plan sees all. */
    public function alerts(Request $request): JsonResponse
    {
        $user = $request->user();
        $units = $user->isSuperAdmin() ? null : ($user->awpUnits() ?: null);

        return response()->json(['data' => [
            'mine' => $this->plan->mine($user->id, $this->today()),
            'calendar' => $this->plan->calendar($this->today(), $units, config('awp.popup_days')),
            'notes' => $this->plan->notes($this->today(), $units, config('awp.popup_days')),
            'units' => $this->plan->alerts($this->today(), $units, 14),
        ]]);
    }

    /** Any staff account can be put in charge, also one of another unit; `unit` says which team they are in. */
    public function people(Request $request): JsonResponse
    {
        $data = $request->validate(['unit' => ['required', Rule::in(array_keys(config('awp.units')))]]);
        $this->requireUnit($request, (int) $data['unit']);

        return response()->json(['data' => LecturerAccounts::exceptLecturers(User::query()->where('is_active', true))
            ->orderBy('name')->get(['id', 'name', 'awp_unit'])
            ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name, 'unit' => $u->awp_unit])->values()]);
    }

    /** The number is given by the system: the next one under the chosen heading (`parent`). */
    public function store(Request $request): JsonResponse
    {
        $head = $request->validate(['year' => ['required', 'integer', 'between:2000,2100'], 'unit' => ['required', Rule::in(array_keys(config('awp.units')))]]);
        $unit = (int) $head['unit'];
        $year = (int) $head['year'];
        $this->requireUnit($request, $unit);
        $parent = (string) $request->validate(['parent' => ['required', 'string', 'max:30', "regex:/^{$unit}(\\.\\d{1,3})*$/"]])['parent'];
        // The unit's own number is always there to add headings under, even before the year has any row.
        abort_if($parent !== (string) $unit && ! AwpActivity::query()->where('year', $year)->where('wbs', $parent)->exists(), 422, 'That heading is not in the plan.');

        return DB::transaction(function () use ($request, $year, $unit, $parent) {
            $used = AwpActivity::query()->where('year', $year)->where('wbs', 'like', "{$parent}.%")->lockForUpdate()->pluck('wbs')
                ->map(fn (string $wbs) => (int) explode('.', substr($wbs, strlen($parent) + 1))[0]);
            $wbs = $parent.'.'.(($used->max() ?? 0) + 1);
            $data = $this->validated($request, $wbs);
            if ($warning = $this->duplicateWarning($request, $year, $unit, ['wbs' => $wbs, ...$data], null)) {
                return $warning;
            }
            $activity = AwpActivity::query()->create(['year' => $year, 'unit' => $unit, 'wbs' => $wbs, ...$data]);

            return response()->json(['data' => ['id' => $activity->id, 'wbs' => $wbs]], 201);
        });
    }

    public function update(Request $request, AwpActivity $activity): JsonResponse
    {
        $this->requireUnit($request, $activity->unit);
        $data = $this->validated($request, $activity->wbs);
        // Only a changed name can make a new duplicate.
        if ($data['name'] !== $activity->name && ($warning = $this->duplicateWarning($request, $activity->year, $activity->unit, ['wbs' => $activity->wbs, ...$data], $activity))) {
            return $warning;
        }
        $activity->update($data);

        return response()->json(['data' => ['id' => $activity->id]]);
    }

    public function destroy(Request $request, AwpActivity $activity): JsonResponse
    {
        $this->requireUnit($request, $activity->unit);
        if (AwpActivity::query()->where('year', $activity->year)->where('wbs', 'like', "{$activity->wbs}.%")->exists()) {
            throw ValidationException::withMessages(['wbs' => ['Remove the activities under this heading first.']]);
        }
        $activity->delete();

        return response()->json(['data' => null]);
    }

    /** Excel of one unit, or of all of them. Reading the plan is enough. */
    public function export(Request $request, WorkPlanTransfer $transfer): BinaryFileResponse
    {
        $data = $request->validate(['year' => ['required', 'integer', 'between:2000,2100'], 'unit' => ['nullable', Rule::in(array_keys(config('awp.units')))]]);
        $units = isset($data['unit']) ? [(int) $data['unit']] : array_keys(config('awp.units'));
        $name = 'work-plan-'.$data['year'].(isset($data['unit']) ? "-unit-{$data['unit']}" : '').'.xlsx';

        return response()->download($transfer->export((int) $data['year'], $units), $name)->deleteFileAfterSend();
    }

    /** One unit, or the whole file; in both cases only units this user may edit are touched. */
    public function import(Request $request, WorkPlanTransfer $transfer): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:5120', 'mimes:xlsx'],
            'year' => ['required', 'integer', 'between:2000,2100'],
            'unit' => ['nullable', Rule::in(array_keys(config('awp.units')))],
            'dry_run' => ['required', 'boolean'],
        ]);
        if (isset($data['unit'])) {
            $this->requireUnit($request, (int) $data['unit']);
            $units = [(int) $data['unit']];
        } else {
            $user = $request->user();
            $units = $user->isSuperAdmin() ? array_keys(config('awp.units')) : $user->awpUnits();
        }
        try {
            $report = $transfer->import($request->file('file')->getRealPath(), (int) $data['year'], $units, $request->boolean('dry_run'));
        } catch (\OpenSpout\Common\Exception\OpenSpoutException) {
            throw ValidationException::withMessages(['file' => ['This file could not be read. Save it as an Excel workbook (.xlsx).']]);
        }
        if ($report['added'] + $report['updated'] + $report['unchanged'] + $report['other_units'] + count($report['problems']) === 0) {
            throw ValidationException::withMessages(['file' => ['No activities found. Keep the tab names of the exported file.']]);
        }

        return response()->json(['data' => $report]);
    }

    /** Who belongs to which unit. Administrators only. */
    public function members(Request $request): JsonResponse
    {
        abort_unless($request->user()->isSuperAdmin(), 403);

        return response()->json(['data' => User::query()->with('roles')->where('is_active', true)->orderBy('name')->get()
            ->reject(fn (User $u) => LecturerAccounts::isLecturerAccount($u) || $u->isSuperAdmin())
            ->map(fn (User $u) => ['id' => $u->id, 'name' => $u->name, 'email' => $u->email, 'unit' => $u->awp_unit])->values()]);
    }

    public function assign(Request $request, User $user): JsonResponse
    {
        abort_unless($request->user()->isSuperAdmin(), 403);
        abort_if(LecturerAccounts::isLecturerAccount($user), 422, 'A lecturer account cannot join a team.');
        $data = $request->validate(['unit' => ['present', 'nullable', Rule::in(array_keys(config('awp.units')))]]);

        DB::transaction(function () use ($user, $data) {
            $user->forceFill(['awp_unit' => $data['unit']])->save();
            $this->syncRole($user);
        });

        return response()->json(['data' => null]);
    }

    /** The focal person of each unit, shown to everyone who reads the plan. */
    public function focals(): JsonResponse
    {
        return response()->json(['data' => AwpFocal::query()->orderBy('unit')->get(['unit', 'user_id', 'name'])]);
    }

    /**
     * Administrators only: a focal with an account may edit the unit, so choosing one gives rights.
     * Neither an account nor a name clears it.
     */
    public function setFocal(Request $request, int $unit): JsonResponse
    {
        abort_unless($request->user()->isSuperAdmin(), 403);
        abort_unless(array_key_exists($unit, config('awp.units')), 404);
        $data = $request->validate([
            'user_id' => ['nullable', 'integer', Rule::exists('users', 'id')->where('is_active', true)],
            'name' => ['nullable', 'string', 'max:150'],
        ]);
        $user = isset($data['user_id']) ? User::query()->find($data['user_id']) : null;
        abort_if($user && LecturerAccounts::isLecturerAccount($user), 422, 'A lecturer account cannot be a focal person.');
        $name = $user?->name ?? trim($data['name'] ?? '');

        DB::transaction(function () use ($unit, $user, $name) {
            $focal = AwpFocal::query()->where('unit', $unit)->lockForUpdate()->first();
            $before = $focal?->user_id;
            $name === '' ? $focal?->delete() : AwpFocal::query()->updateOrCreate(['unit' => $unit], ['user_id' => $user?->id, 'name' => $name]);
            foreach (User::query()->findMany(array_filter([$before, $user?->id])) as $account) {
                $this->syncRole($account);
            }
        });

        return response()->json(['data' => null]);
    }

    /** The role carries the permission to open REG-AWP; membership or being focal says which part they edit. */
    private function syncRole(User $user): void
    {
        if ($user->isSuperAdmin()) {
            return;
        }
        $role = Role::query()->firstOrCreate(['name' => config('awp.member_role')], ['description' => 'Reads the work plan and edits their own unit.']);
        if ($role->wasRecentlyCreated) {
            $role->permissions()->sync(Permission::whereIn('key', ['awp.view', 'awp.update', 'settings.view'])->pluck('id'));
        }
        $user->awpUnits() === [] ? $user->roles()->detach($role->id) : $user->roles()->syncWithoutDetaching([$role->id]);
    }

    private function focalIds(int $unit): array
    {
        return AwpFocal::query()->where('unit', $unit)->whereNotNull('user_id')->pluck('user_id')->all();
    }

    /**
     * 409 when the same name is already under the same heading, or in another unit, unless the user already
     * saw this and saves anyway. The same name under another heading of the unit is normal (one per batch).
     */
    private function duplicateWarning(Request $request, int $year, int $unit, array $data, ?AwpActivity $current): ?JsonResponse
    {
        if ($request->boolean('allow_duplicate')) {
            return null;
        }
        $plain = fn (string $text) => mb_strtolower(trim(preg_replace('/\s+/u', ' ', $text)));
        $heading = fn (string $wbs) => substr($wbs, 0, (int) strrpos($wbs, '.'));
        $name = $plain($data['name']);

        $found = AwpActivity::query()->where('year', $year)->when($current, fn ($q) => $q->whereKeyNot($current->id))
            ->get(['wbs', 'unit', 'name', 'person'])
            ->filter(fn (AwpActivity $a) => $plain($a->name) === $name && ($a->unit !== $unit || $heading($a->wbs) === $heading($data['wbs'])))
            ->take(5)->values();

        return $found->isEmpty() ? null : response()->json([
            'message' => 'This activity is already in the plan.',
            'duplicates' => $found->map->only(['wbs', 'unit', 'name', 'person'])->all(),
        ], 409);
    }

    private function requireUnit(Request $request, int $unit): void
    {
        $user = $request->user();
        abort_unless($user->isSuperAdmin() || in_array($unit, $user->awpUnits(), true), 403, 'You can only edit your own part of the plan.');
    }

    /** A heading needs only its name; an activity also its dates, status and priority. */
    private function validated(Request $request, string $wbs): array
    {
        if (! (new AwpActivity(['wbs' => $wbs]))->isCounted()) {
            return $request->validate(['name' => ['required', 'string', 'max:500']]);
        }
        $data = $request->validate([
            'name' => ['required', 'string', 'max:500'],
            'expense' => ['nullable', 'string', 'max:100'],
            'person' => ['nullable', 'string', 'max:150'],
            'person_user_id' => [
                'nullable', 'integer',
                Rule::exists('users', 'id')->where(fn ($q) => $q->where('is_active', true)),
                // A lecturer account is not staff and never sees the work plan.
                function (string $attribute, mixed $value, \Closure $fail) {
                    if (LecturerAccounts::isLecturerAccount(User::query()->find($value))) {
                        $fail('A lecturer account cannot be put in charge.');
                    }
                },
            ],
            'priority' => ['required', Rule::in(config('awp.priorities'))],
            'status' => ['required', Rule::in(array_keys(config('awp.statuses')))],
            'start_date' => ['required', 'date_format:Y-m-d'],
            'duration_days' => ['required', 'integer', 'between:0,1500'],
            'finalized_on' => ['nullable', 'date_format:Y-m-d'],
            'concern_note' => ['nullable', 'string', 'max:1000'],
        ]);
        $data['person_user_id'] ??= null;
        // With an account chosen, the printed name is the account's.
        if ($data['person_user_id'] !== null) {
            $data['person'] = User::query()->find($data['person_user_id'])->name;
        }

        return $data;
    }

    private function today(): string
    {
        return CarbonImmutable::now('Asia/Phnom_Penh')->toDateString();
    }
}
