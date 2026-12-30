<?php

use App\Http\Middleware\EnsurePermission;
use App\Http\Middleware\EnsureStudentPortalToken;
use App\Http\Middleware\EnsureUserIsActive;
use App\Http\Middleware\PadStudentCode;
use App\Http\Middleware\SecurityHeaders;
use Illuminate\Foundation\Application;
use Illuminate\Foundation\Configuration\Exceptions;
use Illuminate\Foundation\Configuration\Middleware;
use Illuminate\Http\Request;

return Application::configure(basePath: dirname(__DIR__))
    ->withRouting(
        web: __DIR__.'/../routes/web.php',
        api: __DIR__.'/../routes/api.php',
        commands: __DIR__.'/../routes/console.php',
        health: '/up',
    )
    ->withMiddleware(function (Middleware $middleware): void {
        // Requests from the SPA origins in SANCTUM_STATEFUL_DOMAINS get session cookies + CSRF.
        $middleware->statefulApi();

        $middleware->append(SecurityHeaders::class);
        $middleware->append(PadStudentCode::class);

        $middleware->alias([
            'permission' => EnsurePermission::class,
            'active' => EnsureUserIsActive::class,
            'student.portal' => EnsureStudentPortalToken::class,
        ]);

        // This backend is an API for the SPA: never redirect guests to an HTML login page.
        $middleware->redirectGuestsTo(fn () => null);
    })
    ->withExceptions(function (Exceptions $exceptions): void {
        $exceptions->shouldRenderJsonWhen(
            fn (Request $request) => $request->is('api/*', 'login', 'lecturer/login', 'logout', 'sanctum/*') || $request->expectsJson(),
        );
    })->create();
