<?php

use App\Http\Controllers\Auth\AuthenticatedSessionController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// SPA session auth (see AuthenticatedSessionController). CSRF is checked by the web middleware group.
Route::post('/login', [AuthenticatedSessionController::class, 'store'])->middleware('throttle:30,1');
Route::post('/logout', [AuthenticatedSessionController::class, 'destroy']);
