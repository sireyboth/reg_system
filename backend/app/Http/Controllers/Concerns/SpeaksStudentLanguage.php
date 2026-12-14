<?php

namespace App\Http\Controllers\Concerns;

use Illuminate\Http\Request;

/**
 * Public student pages are in Khmer or English (the student picks; the page sends Accept-Language).
 * Messages shown to the student are written in both languages where they are thrown:
 *
 *     $this->say($request, 'This ID is not in this exam.', 'អត្តលេខនេះមិនមានក្នុងការប្រឡងនេះទេ។')
 */
trait SpeaksStudentLanguage
{
    protected function say(Request $request, string $en, string $km): string
    {
        return $request->getPreferredLanguage(['en', 'km']) === 'km' ? $km : $en;
    }
}
