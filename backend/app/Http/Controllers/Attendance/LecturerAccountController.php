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
                'id' => $l->id, 'code' => $l->code, 'name' => $l->name_en, 'name_kh' => $l->name_kh, 'phone' => $l->phone,
                'classes' => (int) ($classes[$l->id] ?? 0),
                'account' => LecturerAccounts::status($l, $users[$l->user_id] ?? null),
                'last_login_at' => ($users[$l->user_id] ?? null)?->last_login_at?->toIso8601String(),
            ])->all(),
            'meta' => ['current_page' => $page->currentPage(), 'last_page' => $page->lastPage(), 'per_page' => $page->perPage(), 'total' => $page->total()],
            'locked' => Lecturer::query()->whereIn('user_id', $locked)->count(),
        ]);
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
            'starts_on' => ['required', 'date_format:Y-m-d'],
            'ends_on' => ['required', 'date_format:Y-m-d', 'after:starts_on'],
            'academic_year_id' => ['nullable', 'integer', Rule::exists('academic_years', 'id')],
            'dry_run' => ['sometimes', 'boolean'],
        ]);
        set_time_limit(280); // below the site's proxy timeout
        $file = $request->file('file');
        $report = $importer->import($file->getRealPath(), $file->getClientOriginalExtension(),
            ['starts_on' => $data['starts_on'], 'ends_on' => $data['ends_on'], 'academic_year_id' => isset($data['academic_year_id']) ? (int) $data['academic_year_id'] : null],
            $request->user()->id, $request->user()->campusIds(), $request->boolean('dry_run'));

        return response()->json($report, $report['fatal'] ? 422 : 200);
    }
}
