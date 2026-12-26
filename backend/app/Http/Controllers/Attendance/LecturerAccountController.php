<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Attendance\AttendanceClass;
use App\Models\Exam\Lecturer;
use App\Models\User;
use App\Services\Attendance\LecturerAccounts;
use App\Services\Attendance\LecturerClassImporter;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Validation\Rule;
use Symfony\Component\HttpFoundation\BinaryFileResponse;

/** Attendance > Lecturers, for the office: the lecturer list with their accounts, password resets and the Excel import. */
class LecturerAccountController extends Controller
{
    public function index(Request $request): JsonResponse
    {
        $data = $request->validate([
            'search' => ['nullable', 'string', 'max:100'],
            'locked' => ['nullable', 'boolean'],
            'per_page' => ['nullable', 'integer', 'between:1,100'],
        ]);
        $locked = User::query()->whereNotNull('locked_at')->select('id');
        $page = Lecturer::query()
            ->when($data['search'] ?? null, fn ($q, $v) => $q->where(fn ($w) => $w->where('code', 'like', "%{$v}%")->orWhere('name_en', 'like', "%{$v}%")->orWhere('name_kh', 'like', "%{$v}%")))
            ->when($data['locked'] ?? null, fn ($q) => $q->whereIn('user_id', $locked))
            ->ordered()->paginate($data['per_page'] ?? 20);

        $users = User::query()->whereIn('id', $page->pluck('user_id')->filter())->get()->keyBy('id');
        $classes = AttendanceClass::query()->visibleTo($request->user())->whereIn('lecturer_id', $page->pluck('id'))
            ->groupBy('lecturer_id')->pluck(DB::raw('count(*)'), 'lecturer_id');

        return response()->json([
            'data' => $page->getCollection()->map(fn (Lecturer $l) => [
                'id' => $l->id, 'code' => $l->code, 'name' => $l->name_en, 'name_kh' => $l->name_kh, 'phone' => $l->phone, 'is_active' => (bool) $l->is_active,
                'classes' => (int) ($classes[$l->id] ?? 0),
                'account' => LecturerAccounts::status($l, $users[$l->user_id] ?? null),
                'last_login_at' => ($users[$l->user_id] ?? null)?->last_login_at?->toIso8601String(),
            ])->all(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'locked' => Lecturer::query()->whereIn('user_id', $locked)->count(),
        ]);
    }

    /** One new lecturer, with a sign-in (first-time password). A whole list comes from the import. */
    public function store(Request $request, LecturerAccounts $accounts): JsonResponse
    {
        $data = $this->validated($request);
        DB::transaction(fn () => $accounts->create(Lecturer::create([...$data, 'is_active' => true])));

        return response()->json(['message' => 'Lecturer added.'], 201);
    }

    /** Name, ID and phone; is_active off = this lecturer can no longer sign in. Their classes and marks stay. */
    public function update(Request $request, Lecturer $lecturer, LecturerAccounts $accounts): JsonResponse
    {
        $data = $this->validated($request, $lecturer) + $request->validate(['is_active' => ['required', 'boolean']]);
        DB::transaction(function () use ($lecturer, $data, $accounts) {
            $lecturer->update($data);
            $accounts->followLecturer($lecturer);
        });

        return response()->json(['message' => 'Lecturer saved.']);
    }

    /** The signed-in lecturer's own details. */
    public function mine(Request $request): JsonResponse
    {
        return response()->json(['data' => $this->own($request)->only(['code', 'name_en', 'name_kh', 'phone'])]);
    }

    /** Lecturers change their own name and phone only; anything else sent along is ignored. Kept in the Change log. */
    public function updateMine(Request $request, LecturerAccounts $accounts): JsonResponse
    {
        $lecturer = $this->own($request);
        $data = $request->validate($this->personalRules());
        DB::transaction(function () use ($lecturer, $data, $accounts) {
            $lecturer->update($data);
            $accounts->followLecturer($lecturer);
        });

        return $this->mine($request);
    }

    private function own(Request $request): Lecturer
    {
        abort_unless(LecturerAccounts::isLecturerAccount($request->user()), 403);

        return Lecturer::query()->where('user_id', $request->user()->id)->firstOrFail();
    }

    private function personalRules(): array
    {
        return [
            'name_en' => ['required', 'string', 'max:255'],
            'name_kh' => ['nullable', 'string', 'max:255'],
            'phone' => ['nullable', 'string', 'max:30'],
        ];
    }

    private function validated(Request $request, ?Lecturer $lecturer = null): array
    {
        return $request->validate([
            // The ID is the user name, so here it is required (Exam Setup allows a lecturer without one).
            'code' => ['required', 'string', 'max:30', Rule::unique('lecturers', 'code')->ignore($lecturer?->id)],
            ...$this->personalRules(),
        ], ['code.unique' => 'Another lecturer already has this ID.']);
    }

    /** A new password (or the first-time password when left empty). Also makes the account when there is none. */
    public function resetPassword(Request $request, Lecturer $lecturer, LecturerAccounts $accounts): JsonResponse
    {
        $data = $request->validate(['password' => ['nullable', 'string', 'min:6', 'max:100']]);
        abort_unless($lecturer->code, 422, 'Give this lecturer an ID first (Exam Setup > Lecturers).');
        $accounts->reset($lecturer, $data['password'] ?? null);

        return response()->json(['message' => 'Password reset.']);
    }

    public function template(LecturerClassImporter $importer): BinaryFileResponse
    {
        $path = tempnam(sys_get_temp_dir(), 'lecturers');
        $importer->template($path);

        return response()->download($path, 'lecturer-list-template.xlsx')->deleteFileAfterSend();
    }

    public function import(Request $request, LecturerClassImporter $importer): JsonResponse
    {
        $data = $request->validate([
            'file' => ['required', 'file', 'max:10240', 'mimes:xlsx,csv,txt'],
            // Both empty: the dates of the academic calendar.
            'starts_on' => ['nullable', 'required_with:ends_on', 'date_format:Y-m-d'],
            'ends_on' => ['nullable', 'required_with:starts_on', 'date_format:Y-m-d', 'after:starts_on'],
            'academic_year_id' => ['nullable', 'integer', Rule::exists('academic_years', 'id')],
            'dry_run' => ['sometimes', 'boolean'],
        ]);
        set_time_limit(280); // below the site's proxy timeout
        $file = $request->file('file');
        $report = $importer->import($file->getRealPath(), $file->getClientOriginalExtension(),
            ['starts_on' => $data['starts_on'] ?? null, 'ends_on' => $data['ends_on'] ?? null, 'academic_year_id' => isset($data['academic_year_id']) ? (int) $data['academic_year_id'] : null],
            $request->user()->id, $request->user()->campusIds(), $request->boolean('dry_run'));

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }
}
