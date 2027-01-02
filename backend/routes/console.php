<?php

use App\Services\Attendance\LecturerSheetImporter;
use App\Models\ActivityLog;
use App\Models\Batch;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Student;
use App\Models\StudentSnapshot;
use App\Models\User;
use App\Services\Attendance\CalendarReminder;
use App\Services\Attendance\ParentBot;
use App\Services\Courses\CourseBackfill;
use App\Services\Letters\LetterRecordLinker;
use App\Services\Reports\DailyStatisticsSender;
use App\Services\Reports\MonthlySnapshotTaker;
use App\Services\Reports\YearOneBoard;
use App\Services\Setup\AcademicSetupTransfer;
use App\Services\Students\NameParts;
use App\Services\Students\StudentIdPadder;
use App\Services\Students\StudentImporter;
use App\Services\Students\StudentPhotos;
use Database\Seeders\DatabaseSeeder;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Carbon;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Hash;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schedule;
use Carbon\CarbonImmutable;
use App\Services\Awp\WorkPlanReminder;
use App\Services\Awp\WorkPlanArranger;
use App\Services\Awp\WorkPlanImporter;
use Illuminate\Support\Str;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

/*
| security:check
| READ-ONLY. Run it on the live server after a deploy: it lists settings and accounts that would make a break-in
| easy. It never prints a password or key. Exit code 1 when something must be fixed.
*/
Artisan::command('security:check', function () {
    $problems = 0;
    $check = function (bool $ok, string $good, string $bad) use (&$problems) {
        $problems += $ok ? 0 : 1;
        $ok ? $this->info("  OK   {$good}") : $this->error("  FIX  {$bad}");
    };
    $isCommon = fn (string $password) => strlen($password) < 6 || in_array($password, ['123456', 'password', 'WU@123456'], true);

    $this->line('Settings');
    $check(app()->isProduction(), 'APP_ENV is production', 'APP_ENV is not production (normal on a development computer)');
    $check(! config('app.debug'), 'APP_DEBUG is off', 'APP_DEBUG is on: errors show code and settings to visitors');
    $check((bool) config('session.secure'), 'Sign-in cookies need https', 'Sign-in cookies may travel over http: set SESSION_SECURE_COOKIE=true');
    $check(! in_array('*', config('cors.allowed_origins'), true), 'Only listed websites may call the API', 'FRONTEND_URLS contains *');

    $this->line('Default passwords');
    $check(! $isCommon((string) config('students.portal_password')), 'ID photo page', 'The ID photo page uses a short, well-known password: set STUDENT_PORTAL_PASSWORD');
    $check(! $isCommon((string) config('students.student_default_password')), 'Students', 'Students start with a short, well-known password: set STUDENT_DEFAULT_PASSWORD');
    $check(! $isCommon((string) config('attendance.lecturer_default_password')), 'Lecturers', 'Lecturers start with a short, well-known password: set LECTURER_DEFAULT_PASSWORD');

    $this->line('Staff accounts');
    $weak = User::query()->where('is_active', true)->where('email', 'not like', '%@lecturer.invalid')->get()
        ->filter(fn (User $u) => collect(DatabaseSeeder::LOCAL_PASSWORDS)->contains(fn ($p) => Hash::check($p, $u->password)));
    $check($weak->isEmpty(), 'No account uses a password from the source code', 'Change the password or disable: '.$weak->pluck('email')->implode(', '));

    return $problems ? 1 : 0;
})->purpose('List unsafe settings and default passwords (read-only)');

Artisan::command('permissions:sync', function () {
    Permission::syncCatalog();
    $this->info('Permissions synced: '.Permission::count().' keys from config/permissions.php.');
})->purpose('Create/remove permission rows to match config/permissions.php');

Artisan::command('admin:create {email : Login email of the super admin}
    {--name=Super Admin : Name shown in the app}
    {--password= : Password (min 8 characters). Left out: asked for, or generated and printed when there is no terminal}', function () {
    $email = strtolower(trim($this->argument('email')));
    if (! filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $this->error("Not a valid email: {$email}");

        return 1;
    }

    $password = $this->option('password');
    $generated = false;
    if (! $password && $this->input->isInteractive()) {
        $password = $this->secret('Password (min 8 characters, leave empty to generate one)');
    }
    if (! $password) {
        $password = Str::password(16, symbols: false);
        $generated = true;
    }
    if (strlen($password) < 8) {
        $this->error('Password must be at least 8 characters.');

        return 1;
    }

    // Same super role the DatabaseSeeder makes: it passes every permission check.
    Permission::syncCatalog();
    $role = Role::firstOrCreate(['name' => 'Administrator'], ['description' => 'Full access to every menu.']);
    $role->forceFill(['is_super' => true])->save();

    // Run again for the same email to reset the password or re-activate the account.
    $user = User::updateOrCreate(['email' => $email], ['name' => $this->option('name'), 'password' => $password, 'is_active' => true]);
    $user->roles()->syncWithoutDetaching([$role->id]);

    $this->info(($user->wasRecentlyCreated ? 'Super admin created: ' : 'Super admin updated: ').$email);
    if ($generated) {
        $this->warn("Generated password: {$password}");
        $this->line('Copy it now: it is not shown again. Change it after logging in.');
    }
})->purpose('Create a super admin, or reset an existing one\'s password and make them super admin');

Artisan::command('students:import {file : Path to the .xlsx or .csv student sheet}
    {--update : Update registrations that already exist (same ID + Major + Batch) instead of only adding their new semesters}
    {--no-create : Reject rows whose faculty, major, batch... is not in Academic Setup yet}
    {--dry-run : Check the file and show the report without saving anything}
    {--user= : Email of the user recorded as the importer}', function () {
    $path = $this->argument('file');
    if (! is_file($path)) {
        $this->error("File not found: {$path}");

        return 1;
    }

    $userId = $this->option('user') ? User::where('email', $this->option('user'))->value('id') : null;
    $importer = new StudentImporter($this->option('update') ? 'update' : 'create', ! $this->option('no-create'), $userId);
    $report = $importer->import($path, (bool) $this->option('dry-run'), pathinfo($path, PATHINFO_EXTENSION));

    if ($report->fatal) {
        $this->error($report->fatal);

        return 1;
    }

    $this->info(($report->dryRun ? '[DRY RUN, nothing saved] ' : '')."Rows: {$report->totalRows}, created: {$report->created}, "
        ."updated: {$report->updated}, failed: {$report->failed}, rows with warnings: {$report->warningRows}");

    foreach ($report->createdSetup as $list => $names) {
        $this->line("New {$list}: ".implode(', ', $names));
    }
    foreach ($report->errors as $error) {
        $this->line("<fg=red>Row {$error['row']} ({$error['student_code']} {$error['name']}):</> ".implode(' ', $error['messages']));
    }
    foreach ($report->warnings as $warning) {
        $this->line("<fg=yellow>Row {$warning['row']} ({$warning['student_code']} {$warning['name']}):</> ".implode(' ', $warning['messages']));
    }

    return $report->failed > 0 ? 2 : 0;
})->purpose('Import students from the registration Excel sheet');

/**
 * Permanently deletes the students the query selects, with their activity log and ID photos.
 * Semesters, scholarships, high school, transfer and status history go with them (ON DELETE CASCADE).
 * A photo file still used by a registration that stays is kept. Returns how many photo files were deleted.
 *
 * @param  Closure(): Builder  $query  returns a fresh query each call
 */
if (! function_exists('forceDeleteStudents')) {
    function forceDeleteStudents(Closure $query): int
    {
        $ids = $query()->pluck('id');
        $photos = $query()->whereNotNull('photo_path')->where('photo_path', '!=', '')->distinct()->pluck('photo_path');

        DB::transaction(function () use ($ids) {
            foreach ($ids->chunk(1000) as $chunk) {
                ActivityLog::where('subject_type', (new Student)->getMorphClass())->whereIn('subject_id', $chunk)->delete();
                Student::withoutGlobalScopes()->withTrashed()->whereIn('id', $chunk)->forceDelete();
            }
        });

        // Files last: if the database step failed, the photos are still there.
        $stillUsed = Student::withoutGlobalScopes()->withTrashed()->whereIn('photo_path', $photos)->pluck('photo_path');
        $orphans = $photos->diff($stillUsed)->values()->all();
        if ($orphans) {
            StudentPhotos::disk()->delete($orphans);
        }

        return count($orphans);
    }
}

/*
| Empties the student list, e.g. before importing the real sheet again.
| Default: soft delete, the same as the Delete button (restorable from "Deleted").
| --permanent: also removes already-deleted students, their semesters, scholarships, status history,
| activity log and ID photos for good. Exams and monthly report snapshots keep their own copies and stay.
*/
Artisan::command('students:clear
    {--permanent : Delete for good (cannot be undone) instead of moving to Deleted}
    {--yes : Skip the confirmation (for scripts)}', function () {
    $permanent = (bool) $this->option('permanent');
    // Console has no signed-in user, but say it plainly: every campus.
    $query = fn () => Student::withoutGlobalScopes()->when($permanent, fn ($q) => $q->withTrashed());

    $count = $query()->count();
    if ($count === 0) {
        $this->info($permanent ? 'No students, nothing to delete.' : 'No students in the list (deleted ones are kept; use --permanent to remove them).');

        return 0;
    }

    $this->warn($permanent
        ? "This PERMANENTLY deletes {$count} students (including ones already in Deleted), with their semesters, scholarships, history and photos. It cannot be undone."
        : "This moves all {$count} students to Deleted. They can be restored from the Students page (switch on \"Deleted\").");

    if (! $this->option('yes')) {
        if (! $this->input->isInteractive()) {
            $this->error('Add --yes to run without a terminal.');

            return 1;
        }
        if ($this->ask('Type DELETE to continue') !== 'DELETE') {
            $this->line('Cancelled. Nothing was deleted.');

            return 1;
        }
    }

    if (! $permanent) {
        // One UPDATE that sets deleted_at; fine for thousands of rows.
        $deleted = $query()->delete();
        $this->info("Moved {$deleted} students to Deleted.");

        return 0;
    }

    $photos = forceDeleteStudents($query);
    $this->info("Permanently deleted {$count} students and {$photos} ID photos.");

    return 0;
})->purpose('Delete every student (soft by default; --permanent removes them and their records for good)');

/*
| Deletes the students with the given IDs (student_code), e.g. a wrong import row.
| One ID can have several registrations (another status or major): all of them are deleted.
| Default: soft delete, the same as the Delete button. --permanent removes them for good, like students:clear --permanent.
*/
Artisan::command('students:delete
    {codes* : Student IDs (student_code), separated by spaces}
    {--permanent : Delete for good (cannot be undone) instead of moving to Deleted}
    {--yes : Skip the confirmation (for scripts)}', function () {
    $permanent = (bool) $this->option('permanent');
    $codes = collect($this->argument('codes'))->map(fn ($c) => trim($c))->filter()->unique()->values();
    $query = fn () => Student::withoutGlobalScopes()->when($permanent, fn ($q) => $q->withTrashed())->whereIn('student_code', $codes);

    $students = $query()->orderBy('student_code')->get();
    $missing = $codes->diff($students->pluck('student_code'));
    if ($missing->isNotEmpty()) {
        $this->warn('Not found'.($permanent ? '' : ' (or already in Deleted)').': '.$missing->implode(', '));
    }
    if ($students->isEmpty()) {
        $this->info('Nothing to delete.');

        return $missing->isNotEmpty() ? 1 : 0;
    }

    $this->table(['ID', 'Name (EN)', 'Name (KH)', 'Status', 'In Deleted'], $students->map(fn ($s) => [
        $s->student_code, $s->name_en, $s->name_kh, $s->status, $s->trashed() ? 'yes' : '',
    ])->all());

    $count = $students->count();
    $this->warn($permanent
        ? "This PERMANENTLY deletes these {$count} registrations, with their semesters, scholarships, history and photos. It cannot be undone."
        : "This moves these {$count} registrations to Deleted. They can be restored from the Students page (switch on \"Deleted\").");

    if (! $this->option('yes')) {
        if (! $this->input->isInteractive()) {
            $this->error('Add --yes to run without a terminal.');

            return 1;
        }
        if ($this->ask('Type DELETE to continue') !== 'DELETE') {
            $this->line('Cancelled. Nothing was deleted.');

            return 1;
        }
    }

    if (! $permanent) {
        // One by one so each delete is recorded in the activity log, like the Delete button.
        $students->each->delete();
        $this->info("Moved {$count} registrations to Deleted.");

        return 0;
    }

    $photos = forceDeleteStudents($query);
    $this->info("Permanently deleted {$count} registrations and {$photos} ID photos.");

    return 0;
})->purpose('Delete students by ID (soft by default; --permanent removes them and their records for good)');

/*
| Brings one batch back from Deleted, e.g. after somebody deleted it by mistake.
| - Only IDs that start with 00: the same list imported after Excel dropped the zeros (26712 for 0026712) leaves
|   wrong copies in Deleted, and those must stay there.
| - A student whose copy without the zeros is active is not restored: the same person would be listed twice.
| - --from / --to: only students deleted in that period (Cambodia time), so older deletions stay deleted.
| Safe to run again: students already restored are no longer in Deleted.
*/
Artisan::command('students:restore
    {batch : Batch code, e.g. B24}
    {--from= : Only students deleted at or after this time, Cambodia time ("2026-12-28 14:00")}
    {--to= : Only students deleted up to and including this minute, Cambodia time ("2026-12-28 15:30")}
    {--dry-run : Only show what would be restored}
    {--yes : Skip the confirmation (for scripts)}', function () {
    $zone = 'Asia/Phnom_Penh';
    $batch = Batch::where('code', $this->argument('batch'))->first();
    if (! $batch) {
        $this->error("Batch \"{$this->argument('batch')}\" is not in Academic Setup.");

        return 1;
    }

    try {
        $from = $this->option('from') ? CarbonImmutable::parse($this->option('from'), $zone)->utc() : null;
        // Deletions carry seconds: "to 15:30" must include 15:30:42.
        $to = $this->option('to') ? CarbonImmutable::parse($this->option('to'), $zone)->endOfMinute()->utc() : null;
    } catch (Throwable) {
        $this->error('--from and --to must be dates like "2026-12-28 14:00".');

        return 1;
    }

    $deleted = Student::onlyTrashed()->where('batch_id', $batch->id)
        ->when($from, fn ($q) => $q->where('deleted_at', '>=', $from))
        ->when($to, fn ($q) => $q->where('deleted_at', '<=', $to))
        ->with('campus:id,name_en')->orderBy('student_code')->get();
    [$padded, $unpadded] = $deleted->partition(fn (Student $s) => str_starts_with($s->student_code, '00'));

    $key = fn (Student $s) => ltrim($s->student_code, '0').'|'.$s->major_id;
    $active = Student::where('batch_id', $batch->id)->get(['id', 'student_code', 'major_id'])->keyBy($key);
    [$clashes, $students] = $padded->partition(fn (Student $s) => $active->has($key($s)));

    $this->line("Batch {$batch->code}: {$deleted->count()} students in Deleted".($from || $to ? ' for this period.' : '.'));
    $this->line("Left in Deleted, ID does not start with 00: {$unpadded->count()}");
    if ($clashes->isNotEmpty()) {
        $this->warn("Left in Deleted, already active under another form of the ID: {$clashes->count()}");
        $this->table(['Deleted ID', 'Name (EN)', 'Active ID'], $clashes->map(fn ($s) => [
            $s->student_code, $s->name_en, $active[$key($s)]->student_code,
        ])->all());
    }
    if ($students->isEmpty()) {
        $this->info('Nothing to restore.');

        return 0;
    }

    // Grouped by when they were deleted: one mistake shows as one block of minutes.
    $this->table(['Deleted at (Cambodia)', 'Campus', 'Students', 'First ID', 'Last ID'], $students
        ->groupBy(fn ($s) => $s->deleted_at->setTimezone($zone)->format('Y-m-d H:i').'|'.$s->campus?->name_en)->sortKeys()
        ->map(fn ($group, $name) => [...explode('|', $name, 2), $group->count(), $group->first()->student_code, $group->last()->student_code])
        ->values()->all());
    $this->info("To restore: {$students->count()} students");

    if ($this->option('dry-run')) {
        $this->line('Preview only. Nothing was changed.');

        return 0;
    }
    if (! $this->option('yes')) {
        if (! $this->input->isInteractive()) {
            $this->error('Add --yes to run without a terminal.');

            return 1;
        }
        if ($this->ask('Type RESTORE to continue') !== 'RESTORE') {
            $this->line('Cancelled. Nothing was restored.');

            return 1;
        }
    }

    // One by one so the Audit Log records each student; in groups so a lost connection keeps the finished ones.
    foreach ($students->chunk(200) as $chunk) {
        DB::transaction(fn () => $chunk->each(fn (Student $s) => $s->restore()));
    }
    $this->info("Restored {$students->count()} students.");

    return 0;
})->purpose('Restore the deleted students of one batch (IDs starting with 00 only)');

/*
| Empties Deleted: removes for good the students who are ALREADY in Deleted. Active students are never touched
| (students:clear --permanent deletes those too). Needed before importing the same ID + Major + Batch again, because
| a student in Deleted still blocks the import.
| Kept in Deleted, and listed with the reason:
| - students with a letter, digital request or contract: the database refuses to delete them, and one would stop the whole run.
| - students with attendance, scores or a campus transfer: real history that would disappear with them.
|   To remove one of these anyway: students:delete {id} --permanent (not possible for the first group).
| --from / --to work like students:restore.
*/
Artisan::command('students:purge-deleted
    {batch? : Batch code, e.g. B24}
    {--all : Every batch, instead of one}
    {--from= : Only students deleted at or after this time, Cambodia time ("2026-12-28 14:00")}
    {--to= : Only students deleted up to and including this minute, Cambodia time ("2026-12-28 15:30")}
    {--dry-run : Only show what would be deleted}
    {--yes : Skip the confirmation (for scripts)}', function () {
    $zone = 'Asia/Phnom_Penh';
    $code = $this->argument('batch');
    // Exactly one of the two, so a forgotten batch code never means "everything".
    if (($code !== null) === (bool) $this->option('all')) {
        $this->error('Give one batch code (students:purge-deleted B24), or --all for every batch.');

        return 1;
    }
    $batch = $code !== null ? Batch::where('code', $code)->first() : null;
    if ($code !== null && ! $batch) {
        $this->error("Batch \"{$code}\" is not in Academic Setup.");

        return 1;
    }

    try {
        $from = $this->option('from') ? CarbonImmutable::parse($this->option('from'), $zone)->utc() : null;
        $to = $this->option('to') ? CarbonImmutable::parse($this->option('to'), $zone)->endOfMinute()->utc() : null;
    } catch (Throwable) {
        $this->error('--from and --to must be dates like "2026-12-28 14:00".');

        return 1;
    }

    $keepIfIn = [
        'letters' => 'letter', 'student_requests' => 'digital request', 'student_contracts' => 'contract',
        'attendance_records' => 'attendance', 'attendance_grades' => 'class scores', 'student_subject_results' => 'subject scores',
        'campus_transfers' => 'campus transfer',
    ];
    $deleted = fn () => Student::onlyTrashed()
        ->when($batch, fn ($q) => $q->where('batch_id', $batch->id))
        ->when($from, fn ($q) => $q->where('deleted_at', '>=', $from))
        ->when($to, fn ($q) => $q->where('deleted_at', '<=', $to));
    $has = fn (string $table) => fn ($q) => $q->selectRaw('1')->from($table)->whereColumn("{$table}.student_id", 'students.id');
    $purge = function () use ($deleted, $has, $keepIfIn) {
        $query = $deleted();
        foreach (array_keys($keepIfIn) as $table) {
            $query->whereNotExists($has($table));
        }

        return $query;
    };

    $students = $purge()->with(['batch:id,code', 'campus:id,name_en'])->orderBy('student_code')
        ->get(['id', 'student_code', 'batch_id', 'campus_id', 'deleted_at']);
    $total = $deleted()->count();
    $this->line(($batch ? "Batch {$batch->code}" : 'All batches').": {$total} students in Deleted".($from || $to ? ' for this period.' : '.'));

    if ($total > $students->count()) {
        $this->warn('Kept in Deleted, they have records that must stay: '.($total - $students->count()));
        $rows = [];
        foreach ($keepIfIn as $table => $reason) {
            foreach ($deleted()->whereExists($has($table))->get(['id', 'student_code', 'name_en']) as $s) {
                $rows[$s->id] ??= [$s->student_code, $s->name_en, []];
                $rows[$s->id][2][] = $reason;
            }
        }
        $this->table(['ID', 'Name (EN)', 'Has'], collect($rows)->sortBy(0)->map(fn ($r) => [$r[0], $r[1], implode(', ', $r[2])])->values()->all());
    }
    if ($students->isEmpty()) {
        $this->info('Nothing to delete.');

        return 0;
    }

    $this->table(['Deleted at (Cambodia)', 'Batch', 'Campus', 'Students', 'First ID', 'Last ID'], $students
        ->groupBy(fn ($s) => $s->deleted_at->setTimezone($zone)->format('Y-m-d H:i').'|'.$s->batch?->code.'|'.$s->campus?->name_en)->sortKeys()
        ->map(fn ($group, $name) => [...explode('|', $name, 3), $group->count(), $group->first()->student_code, $group->last()->student_code])
        ->values()->all());
    $this->warn("To delete PERMANENTLY: {$students->count()} students, with their semesters, scholarships, history and photos. It cannot be undone.");

    if ($this->option('dry-run')) {
        $this->line('Preview only. Nothing was changed.');

        return 0;
    }
    if (! $this->option('yes')) {
        if (! $this->input->isInteractive()) {
            $this->error('Add --yes to run without a terminal.');

            return 1;
        }
        if ($this->ask('Type DELETE to continue') !== 'DELETE') {
            $this->line('Cancelled. Nothing was deleted.');

            return 1;
        }
    }

    $photos = forceDeleteStudents($purge);
    $this->info("Permanently deleted {$students->count()} students and {$photos} ID photos.");

    return 0;
})->purpose('Empty Deleted: permanently remove students already in Deleted (never active ones)');

/*
| Adds the missing 00 to student IDs that lost it in Excel (26712 -> 0026712). A student who is also registered
| under the full ID is merged into that record. Short IDs in exams, sign-ins, phones and certificates are fixed too. The rules are in StudentIdPadder.
| Safe to run again: fixed students no longer have a short ID.
*/
Artisan::command('students:pad-ids
    {--dry-run : Only show what would change}
    {--yes : Skip the confirmation (for scripts)}', function (StudentIdPadder $padder) {
    $plan = collect($padder->plan());
    $codes = collect($padder->planCodes());
    if ($plan->isEmpty() && $codes->isEmpty()) {
        $this->info('Every student ID already has its full 7 digits.');

        return 0;
    }

    $titles = ['rename' => 'Add 00', 'merge' => 'Merge into the record with 00', 'leave' => 'Left alone, for the registrar'];
    foreach ($titles as $action => $title) {
        $rows = $plan->where('action', $action);
        if ($rows->isEmpty()) {
            continue;
        }
        $this->line("{$title}: {$rows->count()}");
        $this->table(['ID', 'New ID', 'Name (EN)', 'Major', 'Batch', 'Details'], $rows->map(fn ($r) => [
            $r['student']->student_code, $r['code'], $r['student']->name_en, $r['student']->major?->name_en, $r['student']->batch?->code, $r['details'],
        ])->values()->all());
    }

    if ($codes->isNotEmpty()) {
        $this->line('Short IDs saved in other places (exams, sign-ins, phones, certificates, class-only students):');
        $this->table(['Where', 'ID', 'New ID', 'Name', 'Result'], $codes->map(fn ($r) => [
            $r['table'] === 'students' ? 'class-only student' : $r['table'], $r['old'], $r['code'], $r['name'] ?? '', $r['reason'] ? "Left alone: {$r['reason']}" : 'Add 00',
        ])->all());
    }

    $todo = $plan->where('action', '!=', 'leave');
    $codesTodo = $codes->whereNull('reason');
    $this->info("To fix: {$todo->count()} of {$plan->count()} students");
    if ($codes->isNotEmpty()) {
        $this->info("To fix: {$codesTodo->count()} of {$codes->count()} IDs in other places");
    }
    if ($todo->isEmpty() && $codesTodo->isEmpty()) {
        return 0;
    }
    if ($this->option('dry-run')) {
        $this->line('Preview only. Nothing was changed.');

        return 0;
    }
    if (! $this->option('yes')) {
        if (! $this->input->isInteractive()) {
            $this->error('Add --yes to run without a terminal.');

            return 1;
        }
        if ($this->ask('Type FIX to continue') !== 'FIX') {
            $this->line('Cancelled. Nothing was changed.');

            return 1;
        }
    }

    // Before the students: their other work must already carry the full ID when they are renamed or merged.
    DB::transaction(fn () => $codesTodo->each(fn ($row) => $padder->applyCode($row)));
    $todo->each(fn ($item) => $padder->apply($item));
    $this->info("Fixed {$todo->count()} students and {$codesTodo->count()} IDs in other places.");

    return 0;
})->purpose('Add the missing 00 to short student IDs and merge their duplicate records');

/*
| students:photos-check
| Shows which disk ID photos use, tests that a file can be written there, and counts students whose
| photo file is missing (a broken image on the site). --clear-missing empties those paths so the
| student shows "No photo" again and the photo can be uploaded again.
*/
Artisan::command('students:photos-check {--clear-missing : Clear photo_path for students whose file is missing}', function () {
    $name = StudentPhotos::diskName();
    $config = config("filesystems.disks.{$name}");
    if (! $config) {
        $this->error("Disk \"{$name}\" (STUDENT_PHOTO_DISK) is not configured. Disks: ".implode(', ', array_keys(config('filesystems.disks'))));

        return 1;
    }

    $this->line("Photo disk: {$name} (driver {$config['driver']})");
    if ($config['driver'] === 'local') {
        $this->warn('This is the server\'s own disk: on Laravel Cloud it is wiped on every deploy. Set STUDENT_PHOTO_DISK to the attached bucket\'s disk name.');
    }

    $disk = StudentPhotos::disk();
    $probe = 'student-photos/.write-test-'.Str::random(8);
    try {
        $ok = $disk->put($probe, 'ok') && $disk->get($probe) === 'ok';
        $disk->delete($probe);
        $ok ? $this->info('Write test: OK') : $this->error('Write test: FAILED (the disk returned false; check its keys, bucket and endpoint).');
    } catch (Throwable $e) {
        $this->error('Write test: FAILED - '.$e->getMessage());
    }

    $paths = Student::withoutGlobalScopes()->withTrashed()->whereNotNull('photo_path')->where('photo_path', '!=', '')
        ->distinct()->pluck('photo_path');
    $missing = $paths->reject(fn ($p) => rescue(fn () => $disk->exists($p), false, false))->values();
    $this->line("Students' photos: {$paths->count()} files, {$missing->count()} missing.");

    if ($missing->isNotEmpty() && $this->option('clear-missing')) {
        $cleared = Student::withoutGlobalScopes()->withTrashed()->whereIn('photo_path', $missing)
            ->update(['photo_path' => null, 'photo_uploaded_at' => null]);
        $this->info("Cleared {$cleared} registrations: they show \"No photo\" and can be uploaded again.");
    } elseif ($missing->isNotEmpty()) {
        $this->line('Run again with --clear-missing to mark them as "No photo".');
    }

    return 0;
})->purpose('Check the ID photo disk and find students whose photo file is missing');

/*
| students:deploy-check
| READ-ONLY. Run on production before deploying the "one registration = ID + Major + Batch" change
| (migration 2026_12_17_120000) and before any students:clear --permanent + re-import. It shows:
|  1. Clashes: registrations sharing ID + Major + Batch (deleted ones included). The migration
|     refuses to run while any exist, so merge them first.
|  2. What a permanent clear would remove (photos, semesters, scholarships...).
|  3. Students changed after they were created (by hand on the site, or by an update-mode import):
|     work a clear + re-import from Excel would undo.
| Exit code 1 when there are clashes, so it can also gate a deploy script.
*/
Artisan::command('students:deploy-check {--limit=30 : How many clashes / changed students to list}', function () {
    $limit = max(1, (int) $this->option('limit'));
    $students = fn () => DB::table('students'); // query builder: no campus scope, deleted rows included

    // 1. Clashes on the new key.
    $groups = $students()->select('student_code', 'major_id', 'batch_id', DB::raw('count(*) as n'))
        ->groupBy('student_code', 'major_id', 'batch_id')->havingRaw('count(*) > 1')
        ->orderBy('student_code')->get();

    $this->newLine();
    $this->line('<options=bold>1. Same ID + Major + Batch registered more than once</>');
    if ($groups->isEmpty()) {
        $this->info('   None. The migration can run.');
    } else {
        $this->error("   {$groups->count()} group(s), ".$groups->sum('n').' registrations. Merge each group into one record before deploying.');
        $shown = $groups->take($limit);
        $rows = $students()->leftJoin('majors as m', 'm.id', '=', 'students.major_id')
            ->leftJoin('batches as b', 'b.id', '=', 'students.batch_id')
            ->whereIn('student_code', $shown->pluck('student_code'))
            ->get(['students.id', 'students.student_code', 'students.name_en', 'students.status', 'students.major_id',
                'students.batch_id', 'students.deleted_at', 'm.name_en as major', 'b.code as batch']);
        $terms = DB::table('student_term_records')->whereIn('student_id', $rows->pluck('id'))
            ->orderBy('year_level')->orderBy('semester')->get(['student_id', 'year_level', 'semester', 'status'])->groupBy('student_id');

        $table = [];
        foreach ($shown as $g) {
            foreach ($rows->where('student_code', $g->student_code)->where('major_id', $g->major_id)->where('batch_id', $g->batch_id) as $r) {
                $table[] = [$r->student_code, $r->id, $r->name_en, $r->major, $r->batch ?? '(none)', $r->status ?? '', $r->deleted_at ? 'yes' : '',
                    ($terms[$r->id] ?? collect())->map(fn ($t) => "Y{$t->year_level}S{$t->semester}:{$t->status}")->implode(' ')];
            }
        }
        $this->table(['ID', 'Record #', 'Name', 'Major', 'Batch', 'Status col', 'Deleted', 'Semesters'], $table);
        if ($groups->count() > $limit) {
            $this->line('   ...and '.($groups->count() - $limit).' more group(s). Use --limit to see them.');
        }
    }

    // 2. What students:clear --permanent would remove (everything below cascades with the student).
    $this->newLine();
    $this->line('<options=bold>2. What "students:clear --permanent" would delete</>');
    $count = fn (string $table) => DB::table($table)->count();
    $this->table(['What', 'Count'], [
        ['Registrations (in the list)', $students()->whereNull('deleted_at')->count()],
        ['Registrations (in Deleted)', $students()->whereNotNull('deleted_at')->count()],
        ['ID photos (files are deleted too)', $students()->whereNotNull('photo_path')->count()],
        ['Semesters', $count('student_term_records')],
        ['Scholarships', $count('student_scholarships')],
        ['Transfer details', $count('student_transfers')],
        ['Previous education', $count('student_previous_educations')],
        ['Status history', $count('student_status_histories')],
        ['Retake / Add Subject lines', $count('student_retakes')],
        ['Student problems', $count('student_problems')],
    ]);
    $this->line('   Not deleted: exams, monthly report snapshots, users, Academic Setup.');

    // 3. Changes after creation. An import logs one "created" entry per student and bulk-inserts the
    // semesters, scholarships... without logging them. So any "updated" / "deleted" / "restored" entry,
    // or a semester/scholarship/... "created" on its own, means the student was changed later
    // (by hand, by an update-mode import, or a later file adding a semester).
    $this->newLine();
    $this->line('<options=bold>3. Students changed after they were created</>');
    $changes = DB::table('activity_logs as a')->leftJoin('users as u', 'u.id', '=', 'a.causer_id')
        ->where('a.subject_type', (new Student)->getMorphClass())
        ->where(fn ($q) => $q->whereIn('a.event', ['updated', 'deleted', 'restored'])
            ->orWhere(fn ($q) => $q->where('a.event', 'created')->where('a.record_type', '!=', 'Student')))
        ->select('a.subject_id', DB::raw('count(*) as edits'), DB::raw('max(a.created_at) as last_at'), DB::raw('max(u.name) as who'))
        ->groupBy('a.subject_id')->orderByDesc('last_at')->get();
    if ($changes->isEmpty()) {
        $this->info('   None. A clear + re-import loses no later changes.');
    } else {
        $this->warn("   {$changes->count()} student(s) changed after creation. A clear + re-import from Excel would undo these changes.");
        $names = $students()->whereIn('id', $changes->take($limit)->pluck('subject_id'))->get(['id', 'student_code', 'name_en', 'photo_path'])->keyBy('id');
        $this->table(['ID', 'Name', 'Changes', 'Last change', 'By', 'Photo'], $changes->take($limit)->map(fn ($c) => [
            $names[$c->subject_id]->student_code ?? "(record #{$c->subject_id} gone)", $names[$c->subject_id]->name_en ?? '',
            $c->edits, $c->last_at, $c->who ?? '(console / import)', ! empty($names[$c->subject_id]?->photo_path) ? 'yes' : '',
        ])->all());
    }

    $this->newLine();
    $this->line('Nothing was changed: this command only reads.');

    return $groups->isEmpty() ? 0 : 1;
})->purpose('READ-ONLY check before deploying the ID + Major + Batch rule or clearing students: clashes, what a clear deletes, later edits');

/*
| students:fill-names
| Fills blank surname + given name from the full name (English and Khmer), for students imported with only a full
| name. Names already typed are never replaced. Names of three or more words are only listed, because the surname
| may be two words: check them, then run again with --include-long. Safe to run again after an import.
*/
Artisan::command('students:fill-names
    {--dry-run : Only count and list, save nothing}
    {--include-long : Also fill names of three or more words (first word = surname)}
    {--review= : Write the names that need checking to this CSV file}', function (NameParts $names) {
    $pending = $names->pending();
    $this->table(['Names (English and Khmer counted separately)', 'Count'], [
        ['Two words, can be filled', count($pending['ready'])],
        ['Three or more words, please check', count($pending['review'])],
        ['Cannot be split, type by hand', count($pending['unsplit'])],
    ]);

    if ($path = $this->option('review')) {
        $file = @fopen($path, 'w');
        if (! $file) {
            $this->error("Cannot write {$path}");

            return 1;
        }
        fwrite($file, "\u{FEFF}"); // so Excel shows the Khmer text correctly
        fputcsv($file, ['Student ID', 'Language', 'Full name', 'Surname', 'Given name'], escape: '');
        foreach ([...$pending['review'], ...$pending['unsplit']] as $n) {
            fputcsv($file, [$n['student_code'], $n['column'] === 'name_en' ? 'English' : 'Khmer', $n['full'], $n['surname'], $n['given']], escape: '');
        }
        fclose($file);
        $this->line("Names to check: {$path}");
    }

    if ($this->option('dry-run')) {
        $this->line('Dry run: nothing was saved.');

        return 0;
    }

    $fill = $this->option('include-long') ? [...$pending['ready'], ...$pending['review']] : $pending['ready'];
    $names->save($fill);
    $this->info('Filled '.count($fill).' names.');

    return 0;
})->purpose('Fill blank surname and given name from the full name (try --dry-run first)');

Artisan::command('setup:export {--path= : Where to write the JSON (default: database/data/academic-setup.json)}', function () {
    $path = $this->option('path') ?: AcademicSetupTransfer::defaultPath();
    if (! is_dir(dirname($path))) {
        mkdir(dirname($path), 0755, true);
    }
    file_put_contents($path, (new AcademicSetupTransfer)->exportJson());
    $this->info("Academic Setup exported to {$path}");
})->purpose('Write every Academic Setup list (faculties, majors, batches, options...) to one JSON file');

Artisan::command('setup:import {--path= : JSON file to load (default: database/data/academic-setup.json)}
    {--overwrite : Also update rows that already exist with the values in the file}', function () {
    $path = $this->option('path') ?: AcademicSetupTransfer::defaultPath();
    if (! is_file($path)) {
        $this->error("File not found: {$path}");

        return 1;
    }

    try {
        $stats = (new AcademicSetupTransfer)->import(
            json_decode(file_get_contents($path), true, flags: JSON_THROW_ON_ERROR),
            (bool) $this->option('overwrite'),
        );
    } catch (JsonException|InvalidArgumentException $e) {
        $this->error($e->getMessage());

        return 1;
    }

    $this->table(['List', 'Created', 'Updated', 'Unchanged / skipped'],
        collect($stats)->map(fn ($s, $list) => [$list, $s['created'], $s['updated'], $s['skipped']])->values()->all());
})->purpose('Load Academic Setup lists from the JSON written by setup:export');

Artisan::command('reports:snapshot
    {month? : Month to save, as YYYY-MM (default: this month)}
    {--if-missing : Leave a month that is already saved as it is}', function () {
    $month = $this->argument('month') ?: now()->format('Y-m');
    if (! preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
        $this->error('Month must look like 2026-12.');

        return 1;
    }
    if ($this->option('if-missing') && StudentSnapshot::query()->where('month', $month)->exists()) {
        $this->info("{$month} is already saved.");

        return 0;
    }

    $snapshot = (new MonthlySnapshotTaker)->take($month);
    $this->info("Saved {$snapshot->row_count} registrations as {$month} for the monthly report.");
})->purpose('Save the student list as it is now as one month of the monthly report');

/*
| Removes old audit log lines so the activity_logs table does not grow forever.
|
| By default only sign-in / sign-out / failed sign-in lines go: they are most of the volume and
| nobody needs them years later. --all also removes old change lines, which are each student's
| Change log (their history on the student page), so it asks before running.
| Deleted in batches of 1,000 to keep each query short. The prune itself is written to the log.
*/
Artisan::command('logs:prune
    {--days=365 : Keep lines newer than this many days}
    {--all : Also remove old change lines (students, exams, setup, users), not only sign-ins}
    {--dry-run : Only count what would be removed}
    {--yes : Skip the confirmation (for scripts)}', function () {
    $days = (int) $this->option('days');
    if ($days < 30) {
        $this->error('--days must be at least 30.');

        return 1;
    }

    $cutoff = now()->subDays($days);
    $all = (bool) $this->option('all');
    $query = fn () => ActivityLog::where('created_at', '<', $cutoff)
        ->when(! $all, fn ($q) => $q->where('record_type', 'Session'));

    $count = $query()->count();
    $what = $all ? 'audit log lines' : 'sign-in lines';
    if ($count === 0) {
        $this->info("No {$what} older than {$days} days.");

        return 0;
    }
    if ($this->option('dry-run')) {
        $this->info("Would remove {$count} {$what} older than {$days} days (before {$cutoff->toDateString()}).");

        return 0;
    }

    if ($all) {
        $this->warn("This removes {$count} audit log lines older than {$days} days, including students' Change log history. It cannot be undone.");
        if (! $this->option('yes')) {
            if (! $this->input->isInteractive()) {
                $this->error('Add --yes to run without a terminal.');

                return 1;
            }
            if ($this->ask('Type DELETE to continue') !== 'DELETE') {
                $this->line('Cancelled. Nothing was removed.');

                return 1;
            }
        }
    }

    $removed = 0;
    while ($ids = $query()->orderBy('id')->limit(1000)->pluck('id')->all()) {
        $removed += ActivityLog::whereIn('id', $ids)->delete();
    }

    // Removing audit history is itself an action worth keeping. Not filed under any record (subject 0).
    ActivityLog::create([
        'subject_type' => 'system', 'subject_id' => 0, 'record_type' => 'AuditLog', 'record_id' => 0,
        'event' => 'pruned', 'properties' => ['new' => ['lines' => $removed, 'older_than_days' => $days, 'scope' => $all ? 'all' : 'sign-ins']],
        'created_at' => now(),
    ]);

    $this->info("Removed {$removed} {$what} older than {$days} days.");

    return 0;
})->purpose('Remove old audit log lines (sign-ins only by default; --all for every kind)');

/*
| letters:link-certificate-records
| One-off. Letters taken before letters moved to certificate records only have a student_id. This links each to the
| certificate record with the same Student ID. Order of use: create/import certificate records -> import the old
| sheet -> run this for anything left over. --dry-run lists what would be linked and every letter it cannot match
| (nothing is guessed). Safe to run again: letters already linked are not touched.
*/
Artisan::command('letters:link-certificate-records {--dry-run : Only list what would be linked}', function (LetterRecordLinker $linker) {
    $plan = $linker->plan();

    $this->info(count($plan['link']).' letter(s) can be linked.');
    if ($plan['link']) {
        $this->table(['Letter', 'Type', 'Student ID', 'Record #'], array_map(fn ($r) => [$r['reference'], $r['type'], $r['student_code'], $r['record_id']], $plan['link']));
    }
    if ($plan['unmatched']) {
        $this->warn(count($plan['unmatched']).' letter(s) cannot be matched and stay as they are:');
        $this->table(['Letter', 'Type', 'Student ID', 'Reason'], array_map(fn ($r) => [$r['reference'], $r['type'], $r['student_code'], $r['reason']], $plan['unmatched']));
    }

    if ($this->option('dry-run')) {
        $this->line('Dry run: nothing was changed.');

        return 0;
    }

    $this->info('Linked '.$linker->apply($plan).' letter(s).');

    return 0;
})->purpose('Link letters that only have a student_id to certificate records by Student ID (--dry-run to preview)');

Artisan::command('courses:backfill {--dry-run : Print what would happen and save nothing}', function (CourseBackfill $backfill) {
    $dry = (bool) $this->option('dry-run');
    $r = $backfill->run($dry);

    $this->info($dry ? 'DRY RUN: nothing is saved.' : 'Backfill done.');
    $this->line(($dry ? 'Courses to create: ' : 'Courses created: ').($dry ? count($r['to_create']) : $r['created']));
    foreach ($r['to_create'] as $c) {
        $this->line("  + {$c['code']}  {$c['title']}  ({$c['credits']} credits, {$c['rows']} score rows)");
    }
    $this->line('Score rows '.($dry ? 'to link: '.$r['rows_to_link'] : 'linked: '.$r['linked']).' ('.$r['existing_courses_used'].' codes already have a course)');

    if ($r['conflicts']) {
        $this->warn(count($r['conflicts']).' code(s) have more than one title or credits value. The latest typed one is used:');
        foreach ($r['conflicts'] as $c) {
            $this->line("  {$c['code']}");
            foreach ($c['variants'] as $v) {
                $this->line("      {$v['rows']} row(s): \"{$v['title']}\", {$v['credits']} credits");
            }
        }
    }
})->purpose('One time: create courses from the codes already typed in scores and link those scores (use --dry-run first)');

/*
| letters:backfill-transcripts
| Transcripts frozen before the Percent Grade / Grade point columns have no scores in their saved rows.
| This fills Grade point from the letter and Percent Grade from the record only where the letter still matches.
*/
Artisan::command('letters:backfill-transcripts {--dry-run : Only count what would change}', function (\App\Services\Letters\TranscriptBuilder $builder) {
    $total = 0;
    \App\Models\Letter::query()->whereNotNull('snap_transcript')->with('certificateRecord')->each(function ($letter) use ($builder, &$total) {
        $n = $builder->backfillScores($letter, ! $this->option('dry-run'));
        if ($n) {
            $this->line("{$letter->reference()}: {$n} rows");
            $total += $n;
        }
    });
    $this->info(($this->option('dry-run') ? 'Would update ' : 'Updated ')."{$total} rows.");
});

Artisan::command('calendar:remind {--dry-run : Print the message and send nothing} {--date= : Pretend today is this day (Y-m-d)}', function (CalendarReminder $reminder) {
    $today = $this->option('date') ? Carbon::parse($this->option('date')) : Carbon::now('Asia/Phnom_Penh');
    if ($this->option('dry-run')) {
        $this->line($reminder->message($today) ?? 'No calendar date 3 days ahead.');

        return 0;
    }
    $this->info(match ($reminder->send($today)) {
        'sent' => 'Reminder sent.',
        'off' => 'Not sent: set TELEGRAM_BOT_TOKEN and TELEGRAM_CALENDAR_CHAT_ID.',
        'already' => 'Already sent today.',
        default => 'No calendar date 3 days ahead.',
    });

    return 0;
})->purpose('Send the Telegram reminder for the academic calendar dates 3 days ahead');

// A private group has no @name, only a number. Add the bot to the group, write any message there, then run this.
Artisan::command('telegram:chats', function () {
    $token = config('services.telegram.bot_token');
    if (! $token) {
        $this->error('Set TELEGRAM_BOT_TOKEN first.');

        return 1;
    }
    try {
        $response = Http::timeout(10)->get("https://api.telegram.org/bot{$token}/getUpdates");
    } catch (Throwable $e) {
        $this->error(str_replace($token, '***', $e->getMessage()));

        return 1;
    }
    if (! $response->successful()) {
        $this->error($response->status().' '.$response->json('description'));

        return 1;
    }
    $chats = collect($response->json('result'))
        ->map(fn (array $update) => data_get($update, 'message.chat') ?? data_get($update, 'my_chat_member.chat'))
        ->filter()->unique('id');
    if ($chats->isEmpty()) {
        $this->warn('No chat yet. Write a message in the group (for example /start@your_bot), then run this again.');

        return 0;
    }
    $this->table(['Chat ID', 'Name'], $chats->map(fn (array $chat) => [$chat['id'], $chat['title'] ?? $chat['username'] ?? $chat['type']])->values()->all());

    return 0;
})->purpose('List the Telegram groups the bot can see, with their chat IDs');

Artisan::command('telegram:webhook {url? : https://your-site/backend/api/telegram/webhook} {--remove}', function (ParentBot $bot) {
    $token = config('services.telegram.bot_token');
    if (! $token) {
        $this->error('TELEGRAM_BOT_TOKEN is not set.');

        return 1;
    }
    $url = (string) $this->argument('url');
    if (! $this->option('remove') && ! str_starts_with($url, 'https://')) {
        $this->error('Give the public https:// address of /api/telegram/webhook.');

        return 1;
    }
    $response = rescue(fn () => Http::timeout(10)->post(
        "https://api.telegram.org/bot{$token}/".($this->option('remove') ? 'deleteWebhook' : 'setWebhook'),
        $this->option('remove') ? [] : ['url' => $url, 'secret_token' => $bot->webhookSecret(), 'allowed_updates' => ['message']],
    ), null, false);
    if (! $response?->successful()) {
        $this->error($response?->json('description') ?? 'Telegram could not be reached.');

        return 1;
    }
    $this->info($this->option('remove') ? 'Webhook removed.' : 'Parents who write to the bot are now remembered.');

    return 0;
})->purpose('Connect the Telegram bot to this server, so parents who start it can receive report cards');

Artisan::command('awp:arrange {--year=2027}', function (WorkPlanArranger $arranger) {
    $this->info('Renumbered '.$arranger->arrange((int) $this->option('year')).' activities.');
})->purpose('Put related work plan activities together (order in config/awp.php); changes numbers only');

Artisan::command('awp:import {file : The work plan workbook (.xlsx)} {--year=2027}', function (WorkPlanImporter $importer) {
    try {
        $result = $importer->import($this->argument('file'), (int) $this->option('year'));
    } catch (\Throwable $e) {
        $this->error($e->getMessage());

        return 1;
    }
    $this->info("Added {$result['added']}, already there {$result['kept']}, skipped ".count($result['skipped']).'.');
    foreach ($result['skipped'] as $line) {
        $this->warn($line);
    }

    return 0;
})->purpose('Import the unit tabs of the REG-AWP work plan; activities already in the system are not changed');

Artisan::command('awp:remind {--show : Print the message instead of sending it}', function (WorkPlanReminder $reminder) {
    $today = CarbonImmutable::now('Asia/Phnom_Penh');
    if ($this->option('show')) {
        $this->line($reminder->message($today) ?? 'Nothing to report today.');

        return 0;
    }
    try {
        $this->info($reminder->send($today));
    } catch (\Throwable $e) {
        report($e);
        $this->error($e->getMessage());

        return 1;
    }

    return 0;
})->purpose('Send the daily REG-AWP alert to the Telegram group');

Schedule::command('awp:remind')->dailyAt('08:00')->timezone('Asia/Phnom_Penh');

Schedule::command('calendar:remind')->dailyAt('08:00')->timezone('Asia/Phnom_Penh');

// A month nobody saved with "Update" is lost for good, so it is saved on its last evening. A month the
// office saved itself is never replaced.
Schedule::command('reports:snapshot --if-missing')->lastDayOfMonth('23:00')->timezone('Asia/Phnom_Penh');

Artisan::command('reports:daily-telegram', function (DailyStatisticsSender $sender) {
    try {
        $this->info(['sent' => 'Sent.', 'off' => 'Switched off on the Daily Statistics page.', 'already' => 'Already sent today.'][$sender->sendDaily()]);
    } catch (\Throwable $e) {
        report($e);
        $this->error($e->getMessage());

        return 1;
    }

    return 0;
})->purpose("Send the day's student statistics to Telegram");

Artisan::command('reports:year-one-record', function () {
    (new YearOneBoard)->record();
    $this->info("Today's Year 1 payment board is saved.");
})->purpose("Keep today's Year 1 payment board");

// Late in the evening, so the day's last registrations are in it.
Schedule::command('reports:year-one-record')->dailyAt('23:50')->timezone('Asia/Phnom_Penh');

Schedule::command('reports:daily-telegram')->dailyAt(config('students.daily_statistics.send_at'))->timezone('Asia/Phnom_Penh');

// Lecturers' own attendance workbooks (registrar's Google Sheets), a whole folder at once. Rules: LecturerSheetImporter.
// Local or one-off use: it reads files on this computer.
Artisan::command('attendance:import-sheets {folder : Folder with the lecturers\' .xlsx files (subfolders too)} {--dry-run : Show what would happen and save nothing} {--report= : Write every problem and correction to this .csv file}', function (LecturerSheetImporter $importer) {
    $folder = (string) $this->argument('folder');
    if (! is_dir($folder)) {
        $this->error("Folder not found: {$folder}");

        return 1;
    }
    $user = User::query()->whereHas('roles', fn ($q) => $q->where('is_super', true))->orderBy('id')->firstOrFail();
    $files = collect(new RecursiveIteratorIterator(new RecursiveDirectoryIterator($folder, FilesystemIterator::SKIP_DOTS)))
        ->map(fn ($f) => $f->getPathname())->filter(fn ($f) => preg_match('/\.xlsx$/i', $f) && ! str_starts_with(basename($f), '~$'))->sort()->values();
    $lines = [['File', 'Class', 'Result', 'Detail']];
    $total = ['ready' => 0, 'refused' => 0, 'skipped' => 0, 'new_class' => 0, 'added' => 0, 'same' => 0, 'kept' => 0, 'days' => 0, 'makeup' => 0];
    foreach ($files as $file) {
        $r = $importer->import($file, $user, (bool) $this->option('dry-run'));
        $total[$r['status']]++;
        foreach (['new_class', 'added', 'same', 'kept', 'days', 'makeup'] as $key) {
            $total[$key] += (int) $r[$key];
        }
        $short = ltrim(substr($file, strlen($folder)), '\\/');
        if ($r['status'] === 'skipped') {
            continue;
        }
        $this->line(($r['status'] === 'ready' ? '<info>OK</info>      ' : '<error>REFUSED</error> ').$r['class']
            .($r['reason'] ? " | {$r['reason']}" : " | {$r['days']} days, {$r['added']} marks, {$r['students']} in the sheet, {$r['listed']} on the list, ".count($r['fixed']).' corrected, '.count($r['problems']).' problems'));
        if ($r['reason']) {
            $lines[] = [$short, $r['class'], 'Refused', $r['reason']];
        }
        foreach (['fixed' => 'Corrected', 'problems' => 'Not imported'] as $key => $label) {
            foreach ($r[$key] as $detail) {
                $lines[] = [$short, $r['class'], $label, $detail];
            }
        }
    }
    if ($path = $this->option('report')) {
        $out = fopen($path, 'w');
        fwrite($out, "\xEF\xBB\xBF"); // so Excel reads Khmer
        foreach ($lines as $line) {
            fputcsv($out, $line, escape: '');
        }
        fclose($out);
    }
    $this->newLine();
    $this->table(array_keys($total), [array_values($total)]);
    if ($this->option('dry-run')) {
        $this->warn('Dry run: nothing was saved.');
    }

    return 0;
})->purpose("Import a folder of lecturers' attendance sheets: classes and marks (try --dry-run first)");
