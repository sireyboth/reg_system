<?php

namespace App\Http\Controllers\StudentHome;

use App\Http\Controllers\Controller;
use App\Models\HomeNotice;
use App\Services\StudentHome\OfficeInfo;
use Illuminate\Http\JsonResponse;

/** /home, without signing in: the same for everyone, so nothing about a student and no staff name. */
class PublicStudentHomeController extends Controller
{
    /** More would push the services too far down on a phone. */
    private const MAX_NOTICES = 3;

    public function __invoke(): JsonResponse
    {
        $notices = HomeNotice::query()->inState('showing')->orderByDesc('starts_on')->orderByDesc('id')->limit(self::MAX_NOTICES)->get();

        return response()->json(['data' => [
            'notices' => $notices->map(fn (HomeNotice $n) => [
                ...$n->only(['id', 'title_km', 'body_km']),
                'title_en' => $n->title_en ?: $n->title_km,
                'body_en' => $n->body_en ?: $n->body_km,
                'date' => $n->starts_on->format('Y-m-d'),
            ])->all(),
            'office' => OfficeInfo::forStudents(),
            // The same rules as the attendance report, so the two pages can never say different things.
            'absence_rules' => array_map(fn (array $r) => ['from' => $r['from'], 'key' => $r['key']], (array) config('attendance.absence_rules')),
        ]]);
    }
}
