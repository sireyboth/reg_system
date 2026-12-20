<?php

use Illuminate\Database\Migrations\Migration;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Schema;

/**
 * Class attendance by QR scan (see config/attendance.php and App\Services\Attendance).
 *
 *  - campuses get a location and radius: a scan counts only from inside that circle;
 *  - lecturers can be linked to a user account, so a lecturer signs in and sees only their classes;
 *  - attendance_devices: the one phone each student ID is linked to (by a random token kept on the phone);
 *  - attendance_classes: one subject taught to one class (campus, batch, year, major, group, shift) for a term,
 *    with its days, start time and late limit;
 *  - attendance_class_students: the class list, filled from the main list (students can be added or removed);
 *  - attendance_sessions: one class meeting on one date, opened by the lecturer to show the QR code;
 *  - attendance_records: one mark per student per period of a session (present (P), late (L), excused (E), unexcused (U)).
 */
return new class extends Migration
{
    public function up(): void
    {
        // Safe to run again after a failed run. The first production deploy (MySQL) stopped at the
        // attendance_records unique index (its automatic name was 65 characters, MySQL allows 64).
        // MySQL cannot roll back table changes, so the steps before it stayed while the migration
        // was never recorded. Columns are added only if missing. The attendance tables are dropped
        // and made again: they cannot hold data, because the deploy failed and their code never went live.
        Schema::table('campuses', function (Blueprint $table) {
            if (! Schema::hasColumn('campuses', 'latitude')) {
                $table->decimal('latitude', 10, 7)->nullable();
            }
            if (! Schema::hasColumn('campuses', 'longitude')) {
                $table->decimal('longitude', 10, 7)->nullable();
            }
            if (! Schema::hasColumn('campuses', 'attendance_radius_m')) {
                $table->unsignedSmallInteger('attendance_radius_m')->nullable(); // empty = config default
            }
        });

        if (! Schema::hasColumn('lecturers', 'user_id')) {
            Schema::table('lecturers', function (Blueprint $table) {
                $table->foreignId('user_id')->nullable()->unique()->constrained()->nullOnDelete();
            });
        }

        // Leftovers of the failed run, children first (foreign keys).
        Schema::dropIfExists('attendance_records');
        Schema::dropIfExists('attendance_sessions');
        Schema::dropIfExists('attendance_class_students');
        Schema::dropIfExists('attendance_classes');
        Schema::dropIfExists('attendance_devices');

        Schema::create('attendance_devices', function (Blueprint $table) {
            $table->id();
            $table->string('student_code', 30)->unique();   // lower-case: one phone per student ID (every registration)
            $table->char('token_hash', 64)->unique();       // sha256 of the token kept on the phone
            $table->string('device_label', 150)->nullable(); // browser / phone, to help the registrar
            $table->timestamp('linked_at');
            $table->timestamp('last_used_at')->nullable();
            $table->timestamps();
        });

        Schema::create('attendance_classes', function (Blueprint $table) {
            $table->id();
            $table->foreignId('campus_id')->constrained()->restrictOnDelete();
            $table->foreignId('academic_year_id')->nullable()->constrained()->nullOnDelete();
            $table->foreignId('batch_id')->constrained()->restrictOnDelete();
            $table->foreignId('shift_id')->constrained()->restrictOnDelete();
            $table->foreignId('major_id')->nullable()->constrained()->restrictOnDelete();
            $table->foreignId('class_group_id')->nullable()->constrained()->nullOnDelete();
            $table->unsignedTinyInteger('year_level');
            $table->unsignedTinyInteger('semester');
            $table->string('subject', 200);
            $table->foreignId('lecturer_id')->nullable()->constrained('lecturers')->nullOnDelete();
            $table->string('room', 50)->nullable();
            $table->json('weekdays');                          // ISO days: 1 = Monday ... 7 = Sunday
            $table->time('start_time');
            $table->time('end_time');
            $table->unsignedSmallInteger('late_after_minutes');
            // Marks per class day: the registrar's sheet has 2 columns per day for a weekend class (two periods).
            $table->unsignedTinyInteger('periods_per_meeting')->default(1);
            $table->date('starts_on');
            $table->date('ends_on');
            $table->date('makeup_starts_on')->nullable();      // make-up classes after the term
            $table->date('makeup_ends_on')->nullable();
            $table->foreignId('created_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->index(['campus_id', 'batch_id', 'shift_id']);
        });

        Schema::create('attendance_class_students', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_class_id')->constrained()->cascadeOnDelete();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->boolean('added_by_hand')->default(false);
            $table->string('remark', 100)->nullable();           // lecturer's remark on the sheet, e.g. STOPPED
            $table->timestamps();
            $table->unique(['attendance_class_id', 'student_id']);
            $table->index('student_id');
        });

        Schema::create('attendance_sessions', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_class_id')->constrained()->cascadeOnDelete();
            $table->date('date');
            $table->dateTime('starts_at');
            $table->dateTime('ends_at');
            $table->char('code', 12)->unique();               // in the QR link, so session ids are not counted
            $table->char('secret', 64);                       // signs the 30-second QR tokens; never sent out
            $table->dateTime('opened_at')->nullable();
            $table->dateTime('closed_at')->nullable();
            $table->foreignId('opened_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            $table->unique(['attendance_class_id', 'date']);
        });

        Schema::create('attendance_records', function (Blueprint $table) {
            $table->id();
            $table->foreignId('attendance_session_id')->constrained()->cascadeOnDelete();
            $table->foreignId('student_id')->constrained()->cascadeOnDelete();
            $table->unsignedTinyInteger('period')->default(1);        // 1 .. periods_per_meeting
            $table->string('status', 10);                     // present (P), late (L), excused (E), unexcused (U)
            $table->string('source', 10);                     // scan, manual, closed (unexcused when the session closed)
            $table->dateTime('scanned_at')->nullable();
            $table->unsignedInteger('distance_m')->nullable(); // from the campus centre when scanned
            $table->string('note', 255)->nullable();
            $table->foreignId('changed_by')->nullable()->constrained('users')->nullOnDelete();
            $table->timestamps();
            // One mark per student per period: also stops a double scan racing itself.
            // Named by hand: the automatic name is 65 characters, over MySQL's 64 limit.
            $table->unique(['attendance_session_id', 'student_id', 'period'], 'attendance_records_mark_unique');
            $table->index('student_id');
        });
    }

    public function down(): void
    {
        Schema::dropIfExists('attendance_records');
        Schema::dropIfExists('attendance_sessions');
        Schema::dropIfExists('attendance_class_students');
        Schema::dropIfExists('attendance_classes');
        Schema::dropIfExists('attendance_devices');
        Schema::table('lecturers', function (Blueprint $table) {
            // The unique index first: SQLite cannot drop a column that an index still uses.
            $table->dropUnique(['user_id']);
            $table->dropConstrainedForeignId('user_id');
        });
        Schema::table('campuses', function (Blueprint $table) {
            $table->dropColumn(['latitude', 'longitude', 'attendance_radius_m']);
        });
    }
};
