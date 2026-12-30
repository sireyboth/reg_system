<?php

namespace App\Models\Exam;

use App\Models\LookupModel;

/** A lecturer (code = lecturer ID printed on the graders roster). Managed in Exam Setup. */
class Lecturer extends LookupModel
{
    protected $table = 'lecturers';

    protected $hidden = ['photo_path'];
}
