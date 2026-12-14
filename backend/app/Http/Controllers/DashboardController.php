<?php

namespace App\Http\Controllers;

use App\Models\Role;
use App\Models\User;
use App\Services\Dashboard\StudentDashboard;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class DashboardController extends Controller
{
    public function summary(): JsonResponse
    {
        return response()->json([
            'users' => User::count(),
            'active_users' => User::where('is_active', true)->count(),
            'roles' => Role::count(),
            'signed_in_today' => User::where('last_login_at', '>=', now()->startOfDay())->count(),
        ]);
    }

    /** Student figures for the dashboard, optionally narrowed by batch, campus, faculty and shift. */
    public function students(Request $request): JsonResponse
    {
        $filters = $request->validate([
            'batch_id' => ['nullable', 'integer'],
            'campus_id' => ['nullable', 'integer'],
            'faculty_id' => ['nullable', 'integer'],
            'major_id' => ['nullable', 'integer'],
            'shift_id' => ['nullable', 'integer'],
        ]);

        return response()->json((new StudentDashboard($filters))->toArray());
    }
}
