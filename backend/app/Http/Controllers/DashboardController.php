<?php

namespace App\Http\Controllers;

use App\Models\Role;
use App\Models\User;
use Illuminate\Http\JsonResponse;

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
}
