<?php

use App\Models\ActivityLog;
use App\Models\Permission;
use App\Models\Role;
use App\Models\Student;
use App\Models\User;
use App\Services\Reports\MonthlySnapshotTaker;
use App\Services\Setup\AcademicSetupTransfer;
use App\Services\Students\StudentImporter;
use App\Services\Students\StudentPhotos;
use Illuminate\Database\Eloquent\Builder;
use Illuminate\Foundation\Inspiring;
use Illuminate\Support\Facades\Artisan;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

Artisan::command('inspire', function () {
    $this->comment(Inspiring::quote());
})->purpose('Display an inspiring quote');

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
    {--update : Update registrations that already exist (same ID + Status + Major) instead of rejecting them}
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

Artisan::command('reports:snapshot {month? : Month to save, as YYYY-MM (default: this month)}', function () {
    $month = $this->argument('month') ?: now()->format('Y-m');
    if (! preg_match('/^\d{4}-(0[1-9]|1[0-2])$/', $month)) {
        $this->error('Month must look like 2026-12.');

        return 1;
    }

    $snapshot = (new MonthlySnapshotTaker)->take($month);
    $this->info("Saved {$snapshot->row_count} registrations as {$month} for the monthly report.");
})->purpose('Save the student list as it is now as one month of the monthly report');
