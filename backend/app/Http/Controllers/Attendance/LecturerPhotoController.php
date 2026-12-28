<?php

namespace App\Http\Controllers\Attendance;

use App\Http\Controllers\Controller;
use App\Models\Exam\Lecturer;
use App\Services\Attendance\LecturerPhotos;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

/** A lecturer uploads their own photo. There is no lecturer id in the address: only ever their own. */
class LecturerPhotoController extends Controller
{
    public function store(Request $request, LecturerPhotos $photos): JsonResponse
    {
        $lecturer = Lecturer::query()->where('user_id', $request->user()->id)->first();
        abort_unless($lecturer, 403, 'Only a lecturer can upload a lecturer photo.');
        // A profile picture only, so none of the ID card photo rules: just a real image of a sensible size.
        $request->validate(['photo' => ['required', 'file', 'mimes:jpg,jpeg,png', 'max:2048', 'dimensions:max_width=5000,max_height=5000']]);
        abort_unless($photos->store($lecturer, $request->file('photo')), 503, 'The photo could not be saved. Please try again.');

        return response()->json(['data' => ['url' => LecturerPhotos::url($lecturer)]]);
    }
}
