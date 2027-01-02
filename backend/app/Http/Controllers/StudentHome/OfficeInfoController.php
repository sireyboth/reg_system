<?php

namespace App\Http\Controllers\StudentHome;

use App\Http\Controllers\Controller;
use App\Models\ActivityLog;
use App\Models\Campus;
use App\Services\StudentHome\OfficeInfo;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** Student Home Page screen: the office's opening hours and its place at each campus. */
class OfficeInfoController extends Controller
{
    public function show(): JsonResponse
    {
        return response()->json(['data' => OfficeInfo::read(), 'campuses' => Campus::query()->active()->ordered()->get(['id', 'name_en', 'name_kh'])]);
    }

    public function update(Request $request): JsonResponse
    {
        $data = $request->validate([
            'weekday_hours' => ['nullable', 'string', 'max:80'],
            'weekend_hours' => ['nullable', 'string', 'max:80'],
            'weekend_closed' => ['required', 'boolean'],
            'places' => ['present', 'array', 'max:20'],
            'places.*.campus_id' => ['required', 'integer', 'distinct', 'exists:campuses,id'],
            'places.*.place_km' => ['nullable', 'string', 'max:150'],
            'places.*.place_en' => ['nullable', 'string', 'max:150'],
        ]);
        $old = OfficeInfo::read();
        OfficeInfo::save($data, $request->user()->id);
        ActivityLog::record($request->user(), 'OfficeInfo', null, 'updated', ['old' => $this->forLog($old), 'new' => $this->forLog(OfficeInfo::read())]);

        return $this->show();
    }

    /** The audit log shows one value per line, not lists. */
    private function forLog(array $info): array
    {
        return [...$info, 'places' => collect($info['places'])->map(fn (array $p) => implode(' / ', array_filter([$p['place_km'] ?? null, $p['place_en'] ?? null])))->implode('; ')];
    }
}
