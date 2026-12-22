<?php

namespace App\Services\Courses;

use App\Models\Course;
use Illuminate\Support\Collection;

/** Suggestions for the Code / Course title inputs of the score page. */
class CourseSearch
{
    public const LIMIT = 10;

    /**
     * Code starts with the query, OR the title contains it (case-insensitive). Exact code first, then code prefix,
     * then title matches. At most LIMIT rows: id, code, title, credits.
     *
     * @return Collection<int, Course>
     */
    public function suggest(string $q): Collection
    {
        $code = Course::normalizeCode($q);
        $title = mb_strtolower(Course::normalizeTitle($q));
        if ($code === '') {
            return collect();
        }

        return Course::query()
            ->select('id', 'code', 'title', 'credits')
            ->where(fn ($w) => $w
                ->where('code', 'like', $this->escape($code).'%')
                ->orWhereRaw('LOWER(title) like ?', ['%'.$this->escape($title).'%']))
            ->orderByRaw('CASE WHEN code = ? THEN 0 WHEN code LIKE ? THEN 1 ELSE 2 END', [$code, $this->escape($code).'%'])
            ->orderBy('code')
            ->limit(self::LIMIT)
            ->get();
    }

    /**
     * LIKE wildcards typed by the user are dropped instead of escaped: the escape syntax differs between SQLite,
     * MySQL and PostgreSQL, and no course code or title needs them.
     */
    private function escape(string $text): string
    {
        return str_replace(['%', '_', '\\'], '', $text);
    }
}
