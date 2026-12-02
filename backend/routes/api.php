<?php

use App\Http\Controllers\Admin\RoleController;
use App\Http\Controllers\Admin\UserController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\IdCards\IdCardController;
use App\Http\Controllers\IdCards\PublicPhotoController;
use App\Http\Controllers\Setup\LookupController;
use App\Http\Controllers\Setup\SetupController;
use App\Http\Controllers\Setup\SetupTransferController;
use App\Http\Controllers\Students\StudentController;
use App\Http\Controllers\Students\StudentImportExportController;
use App\Http\Controllers\Students\StudentScholarshipController;
use App\Http\Controllers\Students\StudentTermRecordController;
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

// Public page where students upload their own ID card photo (no login). Rate limited per IP.
Route::prefix('public/id-photo')->middleware('throttle:20,1')->group(function () {
    Route::post('/lookup', [PublicPhotoController::class, 'lookup']);
    Route::post('/upload', [PublicPhotoController::class, 'upload']);
});

/*
| Every route below requires a signed-in, active user. Each menu's endpoints additionally require
| that menu's permission (config/permissions.php). The frontend hides menus the user cannot open,
| but this middleware is what actually enforces it.
*/
Route::middleware(['auth:sanctum', 'active'])->group(function () {
    Route::get('/user', fn (Request $request) => new CurrentUserResource($request->user()));

    Route::get('/dashboard/summary', [DashboardController::class, 'summary'])->middleware('permission:dashboard.view');
    Route::get('/dashboard/students', [DashboardController::class, 'students'])->middleware('permission:dashboard.view');

    // ---- Student management ----------------------------------------------------------------

    // All dropdown values for the student form and filters.
    Route::get('/lookups', [LookupController::class, 'index'])
        ->middleware('permission:students.view|students.create|students.update|academic-setup.view');

    // Excel import / export (same column layout as the registration office's sheet).
    Route::get('/students/export', [StudentImportExportController::class, 'export'])->middleware('permission:students.export');
    Route::get('/students/import/template', [StudentImportExportController::class, 'template'])->middleware('permission:students.import|students.export');
    Route::post('/students/import', [StudentImportExportController::class, 'import'])->middleware('permission:students.import');

    Route::get('/students', [StudentController::class, 'index'])->middleware('permission:students.view');
    Route::post('/students', [StudentController::class, 'store'])->middleware('permission:students.create');
    Route::get('/students/{student}', [StudentController::class, 'show'])->middleware('permission:students.view');
    Route::put('/students/{student}', [StudentController::class, 'update'])->middleware('permission:students.update');
    Route::delete('/students/{student}', [StudentController::class, 'destroy'])->middleware('permission:students.delete');
    Route::post('/students/{student}/restore', [StudentController::class, 'restore'])->withTrashed()->middleware('permission:students.delete');
    Route::get('/students/{student}/activity', [StudentController::class, 'activity'])->middleware('permission:students.view');

    // Semester history (Y1S1, Y1S2 ...) and scholarships are part of editing a student.
    Route::scopeBindings()->group(function () {
        Route::get('/students/{student}/term-records', [StudentTermRecordController::class, 'index'])->middleware('permission:students.view');
        Route::post('/students/{student}/term-records', [StudentTermRecordController::class, 'store'])->middleware('permission:students.update');
        Route::put('/students/{student}/term-records/{termRecord}', [StudentTermRecordController::class, 'update'])->middleware('permission:students.update');
        Route::delete('/students/{student}/term-records/{termRecord}', [StudentTermRecordController::class, 'destroy'])->middleware('permission:students.update');

        Route::post('/students/{student}/scholarships', [StudentScholarshipController::class, 'store'])->middleware('permission:students.update');
        Route::put('/students/{student}/scholarships/{scholarship}', [StudentScholarshipController::class, 'update'])->middleware('permission:students.update');
        Route::delete('/students/{student}/scholarships/{scholarship}', [StudentScholarshipController::class, 'destroy'])->middleware('permission:students.update');
    });

    // ---- ID cards ----------------------------------------------------------------------------
    Route::get('/id-cards', [IdCardController::class, 'index'])->middleware('permission:id-cards.view');
    Route::get('/id-cards/{student}', [IdCardController::class, 'show'])->whereNumber('student')->middleware('permission:id-cards.view');
    Route::post('/id-cards/{student}/photo', [IdCardController::class, 'uploadPhoto'])->whereNumber('student')->middleware('permission:id-cards.update');
    Route::delete('/id-cards/{student}/photo', [IdCardController::class, 'deletePhoto'])->whereNumber('student')->middleware('permission:id-cards.update');

    // Academic Setup lists: campuses, faculties, majors, degree-types, shifts, batches, intakes,
    // academic-years, class-groups, options (Absent / PAID From ACC).
    // Export / import as Excel (every list), CSV (one list) or JSON (`php artisan setup:export` format).
    // Declared outside the {type} group so "export" is not read as a list name.
    Route::get('/setup-export', [SetupTransferController::class, 'export'])->middleware('permission:academic-setup.view');
    Route::post('/setup-import', [SetupTransferController::class, 'import'])->middleware('permission:academic-setup.create');
    Route::prefix('setup')->where(['type' => '[a-z-]+'])->group(function () {
        Route::get('/{type}', [SetupController::class, 'index'])->middleware('permission:academic-setup.view');
        Route::post('/{type}', [SetupController::class, 'store'])->middleware('permission:academic-setup.create');
        Route::put('/{type}/{id}', [SetupController::class, 'update'])->whereNumber('id')->middleware('permission:academic-setup.update');
        Route::delete('/{type}/{id}', [SetupController::class, 'destroy'])->whereNumber('id')->middleware('permission:academic-setup.delete');
    });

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
