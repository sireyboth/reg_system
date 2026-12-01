<?php

namespace App\Models;

use App\Models\Concerns\BelongsToStudent;
use Illuminate\Database\Eloquent\Model;

/** High school background: មកពីវិទ្យាល័យ ... លំដាប់ពិន្ទុរួម */
class StudentPreviousEducation extends Model
{
    use BelongsToStudent;

    public const FIELDS = ['high_school', 'track', 'exam_result', 'exam_year', 'certificate_no', 'grade', 'overall_score'];

    protected $table = 'student_previous_educations';

    protected $fillable = self::FIELDS;

    protected function casts(): array
    {
        return ['exam_year' => 'integer'];
    }
}
