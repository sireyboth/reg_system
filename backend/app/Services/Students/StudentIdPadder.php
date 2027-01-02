<?php

namespace App\Services\Students;

use App\Models\Student;
use App\Models\StudentRetake;
use App\Support\StudentCode;
use App\Support\StudentDuplicates;
use Illuminate\Database\Eloquent\Collection;
use Illuminate\Support\Collection as RowList;
use Illuminate\Support\Facades\DB;

/**
 * Gives student IDs that lost their leading zeros in Excel (26712) their full 7 digits back (0026712).
 *
 * Most of these students are also registered under the full ID, same major and batch: usually the short
 * one came from a Retake / Add Subject sheet. That is one registration, so the two are merged:
 * - a semester only the short record has is copied to the full one;
 * - a semester both have keeps the full record's status. When the short one says Retake / Add Subject it is
 *   kept as a Retake & Add Subject line, because the student studied the semester once AND retook it;
 * - blank contact, birthplace and school details are filled, nothing is overwritten;
 * - the short record goes to Deleted untouched, so a wrong merge can be looked up and undone.
 *
 * The ID is also saved as text in exams, sign-ins, phone links and certificates, and on class-only students.
 * Those get their 00 too, otherwise they could no longer be found: every typed ID is filled up to 7 digits.
 *
 * Anything unclear is left alone and listed for the registrar.
 */
class StudentIdPadder
{
    /** Semester status => type of the Retake & Add Subject line. */
    private const RETAKE_TYPES = ['retake_subject' => 'retake', 'add_subject' => 'add'];

    private const DETAILS = [
        'phone', 'father_phone', 'mother_phone', 'nationality', 'occupation', 'place_of_birth', 'address',
        'place_of_birth_en', 'place_of_birth_kh', 'current_address_en', 'current_address_kh',
    ];

    private const SCHOOL_DETAILS = ['high_school', 'track', 'exam_result', 'exam_year', 'certificate_no', 'grade', 'overall_score'];

    /** Work saved under the student's record: a merge would leave it behind on the deleted one. */
    private const LINKED_BY_RECORD = [
        'student_problems', 'student_retakes', 'student_requests', 'student_subject_results', 'letters', 'student_contracts',
        'attendance_class_students', 'attendance_records', 'attendance_grades', 'attendance_rescans',
        'attendance_blocked_scans', 'attendance_scan_blocks', 'parent_sends', 'campus_transfers',
    ];

    /** Work saved under the ID text => the column that, with the ID, must stay unique (null: none; '': the ID alone). */
    private const LINKED_BY_CODE = [
        'exam_candidates' => 'exam_period_id', 'student_portal_accounts' => '', 'attendance_devices' => '',
        'certificate_records' => '', 'attendance_report_downloads' => null,
    ];

    /**
     * What would happen to every short ID outside the main student list. Changes nothing.
     *
     * @return list<array{table:string, id:int, old:string, code:string, name:?string, reason:?string}> reason: why it is left alone
     */
    public function planCodes(): array
    {
        $rows = collect();
        foreach (self::LINKED_BY_CODE as $table => $scope) {
            $columns = ['id', 'student_code', ...($scope ? [$scope] : []), ...($table === 'exam_candidates' ? ['full_name as name'] : [])];
            foreach ($this->shortCodes(DB::table($table)->when($table === 'certificate_records', fn ($q) => $q->whereNull('deleted_at')), $columns) as $row) {
                $rows->push(['table' => $table, 'id' => $row->id, 'old' => $row->student_code, 'code' => StudentCode::normalize($row->student_code),
                    'name' => $row->name ?? null, 'scope' => $scope ? $row->{$scope} : null]);
            }
        }
        $classOnly = DB::table('students')->where('class_only', true)->whereNull('deleted_at');
        foreach ($this->shortCodes($classOnly, ['id', 'student_code', 'name_en as name']) as $row) {
            $rows->push(['table' => 'students', 'id' => $row->id, 'old' => $row->student_code, 'code' => StudentCode::normalize($row->student_code),
                'name' => $row->name, 'scope' => null]);
        }

        // Strict: a plain unique() sees 13806 and 0013806 as the same number.
        $students = Student::withTrashed()->withoutGlobalScopes()
            ->whereIn('student_code', $rows->pluck('old')->merge($rows->pluck('code'))->uniqueStrict()->values())
            ->get(['id', 'student_code', 'name_en', 'name_kh', 'class_only', 'deleted_at'])->groupBy('student_code');

        return $rows->map(fn (array $row) => [...$row, 'reason' => $this->whyKeepCode($row, $students)])->all();
    }

    /** Gives one line of planCodes() its 00. */
    public function applyCode(array $row): void
    {
        DB::table($row['table'])->where('id', $row['id'])->update(['student_code' => $row['code']]);
    }

    private function whyKeepCode(array $row, RowList $students): ?string
    {
        $full = $students->get($row['code']) ?? collect();
        if ($row['table'] === 'students') {
            return $full->isNotEmpty() ? "{$row['code']} is already another record" : null;
        }

        // The short ID may be a typing mistake: the full one must not belong to somebody else.
        $owner = $full->firstWhere('class_only', false);
        $short = ($students->get($row['old']) ?? collect())->first(fn ($s) => ! $s->trashed());
        $other = $owner && (($short && ! $this->samePerson($owner, $short))
            || ($row['name'] !== null && ! $this->samePerson($owner, new Student(['name_en' => $row['name'], 'name_kh' => $row['name']]))));
        if ($other) {
            return "{$row['code']} belongs to another name: {$owner->name_en}";
        }

        $scope = self::LINKED_BY_CODE[$row['table']];
        $taken = $scope !== null && DB::table($row['table'])->where('student_code', $row['code'])
            ->when($scope, fn ($q) => $q->where($scope, $row['scope']))
            ->when($row['table'] === 'certificate_records', fn ($q) => $q->whereNull('deleted_at'))->exists();

        return $taken ? "{$row['code']} already has one here" : null;
    }

    /** Filtered here, not in SQL: "digits only" is written differently in SQLite and the production database. */
    private function shortCodes($query, array $columns)
    {
        return $query->whereRaw('length(student_code) < '.StudentCode::LENGTH)->get($columns)
            ->filter(fn ($row) => StudentCode::normalize($row->student_code) !== $row->student_code);
    }

    /**
     * What would happen to every active student with a short ID. Changes nothing.
     *
     * @return list<array{action:string, student:Student, full:?Student, code:string, details:string}> action: rename | merge | leave
     */
    public function plan(): array
    {
        $ids = $this->shortCodes(Student::query()->toBase(), ['id', 'student_code'])->pluck('id');
        $students = Student::with(['termRecords', 'previousEducation', 'major:id,name_en', 'batch:id,code,name_en'])
            ->whereIn('id', $ids)->orderBy('student_code')->get();

        $sameId = Student::withTrashed()->with(['termRecords', 'previousEducation', 'retakes'])
            ->whereIn('student_code', $students->map(fn ($s) => $this->pad($s->student_code))->unique())->get()->groupBy('student_code');
        $links = $this->links($students);

        return $students->map(fn (Student $s) => $this->planOne($s, $sameId->get($this->pad($s->student_code)) ?? new Collection, $links))->all();
    }

    /** Carries out one line of the plan. */
    public function apply(array $item): void
    {
        DB::transaction(function () use ($item) {
            if ($item['action'] === 'rename') {
                $item['student']->update(['student_code' => $item['code']]);
            } elseif ($item['action'] === 'merge') {
                $this->merge($item['student'], $item['full']);
            }
        });
    }

    private function planOne(Student $short, Collection $sameId, array $links): array
    {
        $code = $this->pad($short->student_code);
        $full = $sameId->first(fn (Student $s) => $s->major_id === $short->major_id && $s->batch_id === $short->batch_id);
        $line = fn (string $action, string $details) => ['action' => $action, 'student' => $short, 'full' => $full, 'code' => $code, 'details' => $details];

        // The full ID must belong to this person, also when it is registered in another major or batch.
        $other = $sameId->first(fn (Student $s) => ! $this->samePerson($s, $short));
        if ($other) {
            return $line('leave', "ID {$code} belongs to another name: {$other->name_en}");
        }
        if ($full?->trashed()) {
            return $line('leave', "{$code} is in Deleted: restore or remove it first");
        }

        $linked = array_unique([...($links['code'][$short->student_code] ?? []), ...($full ? $links['record'][$short->id] ?? [] : [])]);
        if ($linked) {
            return $line('leave', 'Has other records: '.implode(', ', $linked));
        }
        if (! $full) {
            // The importer's rule also guards against anything the lookup above could not see.
            return StudentDuplicates::find($code, $short->major_id, $short->batch_id, $short->id)
                ? $line('leave', "{$code} is already used in this major and batch")
                : $line('rename', 'Add 00 only');
        }

        [$copy, $retakes, $conflicts] = $this->compare($short, $full);
        if ($conflicts) {
            return $line('leave', 'Different status: '.implode(', ', array_map(
                fn ($pair) => "{$pair[0]->label()} {$pair[0]->status} / {$pair[1]->status}", $conflicts)));
        }

        $parts = array_filter([
            $copy ? 'copy '.implode(', ', array_map(fn ($t) => "{$t->label()} {$t->status}", $copy)) : null,
            $retakes ? 'keep as retake line '.implode(', ', array_map(fn ($t) => "{$t->label()} {$t->status}", $retakes)) : null,
        ]);

        return $line('merge', $parts ? implode('; ', $parts) : 'nothing new, same semesters');
    }

    /** @return array{0:list<mixed>, 1:list<mixed>, 2:list<array>} semesters to copy, to keep as retake lines, and in conflict */
    private function compare(Student $short, Student $full): array
    {
        $copy = $retakes = $conflicts = [];
        foreach ($short->termRecords as $term) {
            $same = $full->termRecords->where('year_level', $term->year_level)->where('semester', $term->semester);
            if ($same->isEmpty()) {
                $copy[] = $term;
            } elseif ($same->contains('status', $term->status)) {
                continue;
            } elseif (isset(self::RETAKE_TYPES[$term->status])) {
                $retakes[] = $term;
            } else {
                $conflicts[] = [$term, $same->first()];
            }
        }

        return [$copy, $retakes, $conflicts];
    }

    private function merge(Student $short, Student $full): void
    {
        [$copy, $retakes] = $this->compare($short, $full);

        foreach ($copy as $term) {
            $full->termRecords()->create($term->only(['academic_year_id', 'year_level', 'semester', 'class_group_id', 'status', 'is_paid', 'registered_at', 'note', 'created_by']));
        }
        foreach ($retakes as $term) {
            $type = self::RETAKE_TYPES[$term->status];
            $exists = $full->retakes->contains(fn (StudentRetake $r) => $r->type === $type && $r->year_level === $term->year_level && $r->semester === $term->semester);
            if (! $exists) {
                $full->retakes()->create([
                    'type' => $type, 'year_level' => $term->year_level, 'semester' => $term->semester,
                    'note' => trim("From the duplicate record {$short->student_code}. {$short->note}"),
                ]);
            }
        }

        // Read again: copying a semester may have changed the current year, semester and group.
        $target = $full->fresh('previousEducation');
        $this->fillBlanks($target, $short, self::DETAILS);
        if ($school = $short->previousEducation) {
            $this->fillBlanks($target->previousEducation ?? $target->previousEducation()->make(), $school, self::SCHOOL_DETAILS);
        }

        $short->delete();
    }

    private function fillBlanks($target, $source, array $columns): void
    {
        foreach ($columns as $column) {
            if (blank($target->{$column}) && filled($source->{$column})) {
                $target->{$column} = $source->{$column};
            }
        }
        if ($target->isDirty($columns)) {
            $target->save();
        }
    }

    /** @return array{record: array<int, list<string>>, code: array<string, list<string>>} tables holding other work of these students */
    private function links(Collection $students): array
    {
        $links = ['record' => [], 'code' => []];
        foreach (self::LINKED_BY_RECORD as $table) {
            foreach (DB::table($table)->whereIn('student_id', $students->modelKeys())->distinct()->pluck('student_id') as $id) {
                $links['record'][$id][] = $table;
            }
        }
        // Work saved under the ID text gets its 00 before the students do, so only what stays short is in the way.
        foreach ($this->planCodes() as $row) {
            if ($row['reason'] !== null && $row['table'] !== 'students') {
                $links['code'][$row['old']][] = $row['table'];
            }
        }
        foreach ($students->whereNotNull('photo_path') as $student) {
            $links['record'][$student->id][] = 'ID card photo';
        }

        return $links;
    }

    /** Same English or Khmer name, ignoring spaces and capitals ("VENG HENG" = "VENGHENG"). */
    private function samePerson(Student $a, Student $b): bool
    {
        $clean = fn (?string $name) => mb_strtoupper(preg_replace('/[^\p{L}\p{M}]/u', '', (string) $name));

        return ($clean($a->name_en) !== '' && $clean($a->name_en) === $clean($b->name_en))
            || ($clean($a->name_kh) !== '' && $clean($a->name_kh) === $clean($b->name_kh));
    }

    private function pad(string $code): string
    {
        return (string) StudentCode::normalize($code);
    }
}
