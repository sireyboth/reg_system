<?php

use App\Http\Controllers\Auth\AuthenticatedSessionController;
use App\Http\Controllers\Auth\LecturerSessionController;
use Illuminate\Support\Facades\Route;

Route::get('/', function () {
    return view('welcome');
});

// SPA session auth (see AuthenticatedSessionController). CSRF is checked by the web middleware group.
Route::post('/login', [AuthenticatedSessionController::class, 'store'])->middleware('throttle:30,1');
// Lecturers: lecturer ID + password. 5 wrong passwords lock the account (LecturerAccounts); this limits one network.
Route::post('/lecturer/login', [LecturerSessionController::class, 'store'])->middleware('throttle:30,1');
Route::post('/logout', [AuthenticatedSessionController::class, 'destroy']);
