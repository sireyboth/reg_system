<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;

/**
 * Lecturer module of Attendance:
 *  - users: first sign-in must change the password; 5 wrong passwords lock the account (lecturers only);
 *  - classes: several majors in one class (TESOL + COMM) and a note from the office to the lecturer;
 *  - class list: the day each student joined / left, so attendance counts from the day they joined;
 *  - sessions: when the QR code of each period was first shown (Late counts from there);
 *  - E-Grade scores, and the count of report cards a student downloaded.
 */
return new class extends Migration
{
    public function up(): void
    {
        Schema::table('users', function (Blueprint $table) {
            $table->boolean('must_change_password')->default(false);
            $table->unsignedTinyInteger('failed_sign_ins')->default(0);
            $table->timestamp('locked_at')->nullable();
        });

        Schema::table('attendance_classes', function (Blueprint $table) {
            $table->json('major_ids')->nullable(); // two or more majors; one major stays in major_id
            $table->text('admin_note')->nullable();
        });

        Schema::table('attendance_class_students', function (Blueprint $table) {
            $table->date('joined_on')->nullable();
            $table->date('left_on')->nullable();              // set = no longer in the class, marks kept
            $table->boolean('removed_by_hand')->default(false); // the automatic update never brings them back
            $table->string('admin_note', 255)->nullable();
        });

        Schema::table('attendance_sessions', function (Blueprint $table) {
            $table->json('period_starts')->nullable(); // {"1": "2026-12-25T10:30:00Z", "2": ...}
        });

        Schema::create('attendance_grades', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_class_id')->constrained()->cascadeOnDelete();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->decimal('attendance', 5, 2)->nullable(); // typed by the lecturer; empty = counted from the marks
            $table->decimal('homework_1', 5, 2)->nullable();
            $table->decimal('homework_2', 5, 2)->nullable();
            $table->decimal('homework_3', 5, 2)->nullable();
            $table->decimal('assignment', 5, 2)->nullable();
            $table->decimal('midterm', 5, 2)->nullable();
            $table->decimal('final', 5, 2)->nullable();
            $table->string('remark', 255)->nullable();
            $table->foreignId('updated_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['attendance_class_id', 'student_id'], 'attendance_grades_student_unique');
        });

        Schema::create('attendance_report_downloads', function (Blueprint $table) {
            $table->id();
            $table->string('student_code', 30); // lower-case, like attendance_devices
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            $table->timestamp('created_at')->nullable();
            $table->index(['student_code', 'year_level', 'semester'], 'attendance_report_downloads_term');
        });

        // Students put on the list with the class count from the term start; later ones from the day they were added.
        $classes = DB::table('attendance_classes')->get(['id', 'starts_on', 'created_at'])->keyBy('id');
        DB::table('attendance_class_students')->orderBy('id')->each(function ($row) use ($classes) {
            $class = $classes[$row->attendance_class_id];
            $added = substr((string) $row->created_at, 0, 10);
            DB::table('attendance_class_students')->where('id', $row->id)->update([
                'joined_on' => $added === substr((string) $class->created_at, 0, 10) ? substr((string) $class->starts_on, 0, 10) : $added,
            ]);
        });

        // The old default was 20 minutes; the rule is 15. Classes set to another number on purpose keep it.
        DB::table('attendance_classes')->where('late_after_minutes', 20)->update(['late_after_minutes' => 15]);

        // Lecturers export their own classes' sheets.
        $role = DB::table('roles')->where('name', 'Lecturer')->value('id');
        $permission = DB::table('permissions')->where('key', 'attendance.export')->value('id');
        if ($role && $permission) {
            DB::table('permission_role')->insertOrIgnore(['role_id' => $role, 'permission_id' => $permission]);
        }
        // Now every lecturer gets an account: the dashboard counts and lists the students of the whole university.
        $dashboard = DB::table('permissions')->where('key', 'dashboard.view')->value('id');
        DB::table('permission_role')->where('role_id', $role)->where('permission_id', $dashboard)->delete();
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_report_downloads');
        Schema::dropIfExists('attendance_grades');
        Schema::table('attendance_sessions', fn (Blueprint $table) => $table->dropColumn('period_starts'));
        Schema::table('attendance_class_students', fn (Blueprint $table) => $table->dropColumn(['joined_on', 'left_on', 'removed_by_hand', 'admin_note']));
        Schema::table('attendance_classes', fn (Blueprint $table) => $table->dropColumn(['major_ids', 'admin_note']));
        Schema::table('users', fn (Blueprint $table) => $table->dropColumn(['must_change_password', 'failed_sign_ins', 'locked_at']));
    }
};
