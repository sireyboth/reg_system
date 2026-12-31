<?php

namespace App\Services\StudentHome;

use App\Models\AppSetting;
use App\Models\Campus;

/**
 * When the office is open and where it is at each campus, for "Visit the office" on /home. The office types
 * it on the Student Home Page screen; whatever is still empty is not shown to students.
 */
class OfficeInfo
{
    private const KEY = 'student_home.office';

    /** @return array{weekday_hours: ?string, weekend_hours: ?string, weekend_closed: bool, places: list<array{campus_id: int, place_km: ?string, place_en: ?string}>} */
    public static function read(): array
    {
        $saved = json_decode(AppSetting::get(self::KEY) ?? '', true);

        return [
            'weekday_hours' => $saved['weekday_hours'] ?? null,
            'weekend_hours' => $saved['weekend_hours'] ?? null,
            'weekend_closed' => (bool) ($saved['weekend_closed'] ?? false),
            'places' => $saved['places'] ?? [],
        ];
    }

    public static function save(array $data, int $userId): void
    {
        AppSetting::put(self::KEY, json_encode([
            'weekday_hours' => $data['weekday_hours'] ?? null,
            'weekend_hours' => $data['weekend_closed'] ? null : ($data['weekend_hours'] ?? null),
            'weekend_closed' => $data['weekend_closed'],
            // A campus left empty is not kept: students see only the offices that are filled in.
            'places' => array_values(array_filter($data['places'], fn (array $p) => filled($p['place_km'] ?? null) || filled($p['place_en'] ?? null))),
        ], JSON_UNESCAPED_UNICODE), $userId);
    }

    /** For students: campus names in place of ids, active campuses only. Null when nothing is filled in. */
    public static function forStudents(): ?array
    {
        $info = self::read();
        $places = collect($info['places'])->keyBy('campus_id');
        $campuses = $places->isEmpty() ? collect() : Campus::query()->active()->ordered()->whereKey($places->keys())->get(['id', 'name_en', 'name_kh']);
        $shown = $campuses->map(fn (Campus $c) => [
            'campus_en' => $c->name_en,
            'campus_km' => $c->name_kh ?: $c->name_en,
            // One language may be missing: the other is better than an empty line.
            'place_en' => $places[$c->id]['place_en'] ?? $places[$c->id]['place_km'],
            'place_km' => $places[$c->id]['place_km'] ?? $places[$c->id]['place_en'],
        ])->values()->all();

        if (! $info['weekday_hours'] && ! $info['weekend_hours'] && ! $info['weekend_closed'] && ! $shown) {
            return null;
        }

        return [...$info, 'places' => $shown];
    }
}
