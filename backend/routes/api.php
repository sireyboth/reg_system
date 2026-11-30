<?php

use App\Http\Controllers\Admin\RoleController;
use App\Http\Controllers\Admin\UserController;
use App\Http\Controllers\DashboardController;
use App\Http\Resources\CurrentUserResource;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/health', function () {
    return response()->json([
        'status' => 'ok',
        'app' => config('app.name'),
        'database' => config('database.default'),
    ]);
});

/*
| Every route below requires a signed-in, active user. Each menu's endpoints additionally require
| that menu's permission (config/permissions.php). The frontend hides menus the user cannot open,
| but this middleware is what actually enforces it.
*/
Route::middleware(['auth:sanctum', 'active'])->group(function () {
    Route::get('/user', fn (Request $request) => new CurrentUserResource($request->user()));

    Route::get('/dashboard/summary', [DashboardController::class, 'summary'])->middleware('permission:dashboard.view');

    Route::prefix('admin')->group(function () {
        Route::get('/users', [UserController::class, 'index'])->middleware('permission:users.view');
        Route::post('/users', [UserController::class, 'store'])->middleware('permission:users.create');
        Route::put('/users/{user}', [UserController::class, 'update'])->middleware('permission:users.update');
        Route::delete('/users/{user}', [UserController::class, 'destroy'])->middleware('permission:users.delete');

        // The users screen needs the role list for its role picker.
        Route::get('/roles', [RoleController::class, 'index'])->middleware('permission:roles.view|users.create|users.update');
        Route::get('/permissions', [RoleController::class, 'catalog'])->middleware('permission:roles.view');
        Route::post('/roles', [RoleController::class, 'store'])->middleware('permission:roles.create');
        Route::put('/roles/{role}', [RoleController::class, 'update'])->middleware('permission:roles.update');
        Route::delete('/roles/{role}', [RoleController::class, 'destroy'])->middleware('permission:roles.delete');
    });
});
