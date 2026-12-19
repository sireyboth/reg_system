<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;

class AppServiceProvider extends ServiceProvider
{
    /**
     * Register any application services.
     */
    public function register(): void
    {
        //
    }

    /**
     * Bootstrap any application services.
     */
    public function boot(): void
    {
        $this->limitIdCardPortal();
    }

    /**
     * Rate limits of the public ID card portal (/id-photo), counted per student ID first.
     *
     * Why not just per IP: students on the campus Wi-Fi (or one phone operator's network) share one
     * public IP, so a small per-IP limit would lock out a whole classroom on launch day. One student
     * needs only a handful of requests (sign in, upload, load the photo for the card image), so the
     * per-ID limits stop someone hammering one card, and the per-IP limit only stops a flood.
     */
    private function limitIdCardPortal(): void
    {
        RateLimiter::for('id-portal', function (Request $request) {
            // Not cast with (string): a student_code sent as a list would crash here with a 500 before
            // validation could answer 422. A non-text ID shares one bucket; validation rejects it anyway.
            $input = $request->input('student_code');
            $code = is_string($input) ? mb_strtolower(trim($input)) : '';
            $tooMany = function (Request $request, array $headers) {
                $message = $request->getPreferredLanguage(['en', 'km']) === 'km'
                    ? 'ការព្យាយាមច្រើនពេក។ សូមរង់ចាំមួយនាទី រួចព្យាយាមម្តងទៀត។'
                    : 'Too many attempts. Please wait a minute and try again.';

                // Also under `errors`: the page shows the first field error, in the student's language.
                return response()->json(['message' => $message, 'errors' => ['student_code' => [$message]]], 429, $headers);
            };

            $limits = [
                Limit::perMinute(30)->by('id:'.$code)->response($tooMany),
                Limit::perMinute(600)->by('ip:'.$request->ip())->response($tooMany),
            ];

            // Each upload writes a file to the bucket: a few retries a minute is plenty.
            if ($request->is('api/public/id-photo/upload')) {
                $limits[] = Limit::perMinute(8)->by('upload:'.$code)->response($tooMany);
            }

            return $limits;
        });

        // Attendance scans: a whole class may scan within a minute from the same campus Wi-Fi (one IP),
        // so the IP limit is generous; each phone (token) or student ID gets a few tries a minute.
        RateLimiter::for('attendance', function (Request $request) {
            $tooMany = fn (Request $request, array $headers) => response()->json([
                'reason' => 'too_many',
                'message' => $request->getPreferredLanguage(['en', 'km']) === 'km'
                    ? 'ការព្យាយាមច្រើនពេក។ សូមរង់ចាំមួយនាទី រួចព្យាយាមម្តងទៀត។'
                    : 'Too many attempts. Please wait a minute and try again.',
            ], 429, $headers);
            $who = $request->bearerToken() ? 'phone:'.hash('sha256', $request->bearerToken()) : 'id:'.mb_strtolower(trim((string) $request->input('student_code')));

            return [
                Limit::perMinute(20)->by($who)->response($tooMany),
                Limit::perMinute(1200)->by('ip:'.$request->ip())->response($tooMany),
            ];
        });
    }
}
