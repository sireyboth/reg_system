<?php

namespace App\Providers;

use Illuminate\Cache\RateLimiting\Limit;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\RateLimiter;
use Illuminate\Support\ServiceProvider;
use Illuminate\Validation\Rules\Password;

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
        // Staff passwords. Existing ones keep working; the rule applies when one is set or changed.
        Password::defaults(fn () => Password::min(8)->letters()->numbers());

        $this->limitIdCardPortal();
        $this->limitDigitalDocsPortal();
        $this->limitExamNameSearch();
    }

    /**
     * Name search on the public exam page (on top of the page's 30 a minute per IP): a student needs one
     * or two tries, and a low limit makes it slow to collect names by trying letter after letter.
     */
    private function limitExamNameSearch(): void
    {
        RateLimiter::for('exam-name-search', function (Request $request) {
            $tooMany = function (Request $request, array $headers) {
                $message = $request->getPreferredLanguage(['en', 'km']) === 'km'
                    ? 'ការស្វែងរកច្រើនពេក។ សូមរង់ចាំមួយនាទី ឬស្វែងរកតាមអត្តលេខ។'
                    : 'Too many searches. Please wait a minute, or search by student ID.';

                return response()->json(['message' => $message, 'errors' => ['name' => [$message]]], 429, $headers);
            };

            return [
                Limit::perMinute(15)->by('exam-name:'.$request->ip())->response($tooMany),
                Limit::perHour(120)->by('exam-name-hour:'.$request->ip())->response($tooMany),
            ];
        });
    }

    /**
     * Rate limits of the Digital Docs portal (/docs). Same idea as the ID card portal (per student ID
     * first, so a classroom on one Wi-Fi is not locked out); sign-in per ID is kept low so one
     * student's ID cannot be hammered.
     */
    private function limitDigitalDocsPortal(): void
    {
        RateLimiter::for('docs-portal', function (Request $request) {
            $tooMany = function (Request $request, array $headers) {
                $message = $request->getPreferredLanguage(['en', 'km']) === 'km'
                    ? 'ការព្យាយាមច្រើនពេក។ សូមរង់ចាំបន្តិច រួចព្យាយាមម្តងទៀត។'
                    : 'Too many attempts. Please wait a little and try again.';

                return response()->json(['message' => $message, 'errors' => ['student_code' => [$message]]], 429, $headers);
            };
            $limits = [Limit::perMinute(600)->by('docs-ip:'.$request->ip())->response($tooMany)];

            if ($request->is('api/public/docs/login')) {
                $input = $request->input('student_code');
                $code = is_string($input) ? mb_strtolower(trim($input)) : '';
                $limits[] = Limit::perMinute(10)->by('docs-login:'.$code)->response($tooMany);
                $limits[] = Limit::perHour(40)->by('docs-login-hour:'.$code)->response($tooMany);
            } else {
                // Signed-in routes: counted per sign-in (token), hashed so the token is not a cache key.
                $who = 'docs-token:'.sha1((string) $request->bearerToken());
                $limits[] = Limit::perMinute(60)->by($who)->response($tooMany);
                // Each request writes a file to the bucket.
                if ($request->isMethod('post') && $request->is('api/public/docs/requests')) {
                    $limits[] = Limit::perMinute(5)->by('docs-submit:'.$who)->response($tooMany);
                }
            }

            return $limits;
        });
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
