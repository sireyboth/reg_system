<?php

use App\Http\Controllers\Admin\AuditLogController;
use App\Http\Controllers\Admin\RoleController;
use App\Http\Controllers\Admin\UserController;
use App\Http\Controllers\Attendance\AcademicEventController;
use App\Http\Controllers\Attendance\AttendanceClassController;
use App\Http\Controllers\Attendance\AttendanceSessionController;
use App\Http\Controllers\Attendance\AttendanceSettingsController;
use App\Http\Controllers\Attendance\AttendanceTermController;
use App\Http\Controllers\Attendance\GradeController;
use App\Http\Controllers\Attendance\HolidayController;
use App\Http\Controllers\Attendance\LecturerAccountController;
use App\Http\Controllers\Attendance\LecturerPhotoController;
use App\Http\Controllers\Attendance\PublicAcademicCalendarController;
use App\Http\Controllers\Attendance\PublicAttendanceController;
use App\Http\Controllers\Attendance\TelegramWebhookController;
use App\Http\Controllers\Auth\LecturerSessionController;
use App\Http\Controllers\Awp\WorkPlanController;
use App\Http\Controllers\Certificates\CertificateRecordController;
use App\Http\Controllers\DashboardController;
use App\Http\Controllers\DigitalDocs\PublicRequestCheckController;
use App\Http\Controllers\DigitalDocs\StudentContractController;
use App\Http\Controllers\DigitalDocs\StudentPortalController;
use App\Http\Controllers\DigitalDocs\StudentRequestController;
use App\Http\Controllers\Exams\ExamPaymentController;
use App\Http\Controllers\Exams\ExamPeriodController;
use App\Http\Controllers\Exams\ExamScheduleController;
use App\Http\Controllers\Exams\ExamSetupController;
use App\Http\Controllers\Exams\PublicExamScheduleController;
use App\Http\Controllers\IdCards\IdCardController;
use App\Http\Controllers\IdCards\PublicCardController;
use App\Http\Controllers\IdCards\PublicPhotoController;
use App\Http\Controllers\Letters\LetterController;
use App\Http\Controllers\Reports\DailyStatisticsController;
use App\Http\Controllers\Reports\EnrollmentByYearController;
use App\Http\Controllers\Reports\MonthlyReportController;
use App\Http\Controllers\Reports\ManagementSummaryController;
use App\Http\Controllers\Reports\MonthlyLettersController;
use App\Http\Controllers\Reports\MonthlyStatisticsController;
use App\Http\Controllers\Reports\SegmentationReportController;
use App\Http\Controllers\Reports\StudentReportController;
use App\Http\Controllers\Reports\StudentsByClassController;
use App\Http\Controllers\Setup\CourseController;
use App\Http\Controllers\Setup\CurriculumSubjectController;
use App\Http\Controllers\Setup\FoundationCourseController;
use App\Http\Controllers\Setup\LookupController;
use App\Http\Controllers\Setup\SetupController;
use App\Http\Controllers\Setup\SetupTransferController;
use App\Http\Controllers\StudentHome\HomeNoticeController;
use App\Http\Controllers\StudentHome\OfficeInfoController;
use App\Http\Controllers\StudentHome\PublicStudentHomeController;
use App\Http\Controllers\Students\CampusTransferController;
use App\Http\Controllers\Students\StudentAccountController;
use App\Http\Controllers\Students\StudentBulkController;
use App\Http\Controllers\Students\StudentController;
use App\Http\Controllers\Students\StudentImportExportController;
use App\Http\Controllers\Students\StudentMoveController;
use App\Http\Controllers\Students\StudentPickerController;
use App\Http\Controllers\Students\StudentProblemController;
use App\Http\Controllers\Students\StudentRetakeController;
use App\Http\Controllers\Students\StudentScholarshipController;
use App\Http\Controllers\Students\StudentScoreController;
use App\Http\Controllers\Students\StudentTermRecordController;
use App\Http\Resources\CurrentUserResource;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Route;

Route::get('/health', function () {
    return response()->json([
        'status' => 'ok',
        'app' => config('app.name'),
    ]);
});

// Student ID card portal: students sign in with their student ID and the shared portal password,
// check their card, upload a photo and download the card. No accounts. Rate limited per student ID
// and per IP (the `id-portal` limiter, AppServiceProvider).
Route::prefix('public/id-photo')->middleware('throttle:id-portal')->group(function () {
    Route::post('/login', [PublicPhotoController::class, 'login']);
    Route::post('/check', [PublicPhotoController::class, 'check']); // opens /home, does not count as a sign-in
    Route::post('/upload', [PublicPhotoController::class, 'upload']);
    Route::post('/photo', [PublicPhotoController::class, 'photo']);
    Route::post('/downloaded', [PublicPhotoController::class, 'downloaded']);
});

// What an ID card's QR code opens: the card's details, by signed token. No sign-in. Rate limited per IP.
Route::get('/public/id-card/{token}', [PublicCardController::class, 'show'])->middleware('throttle:60,1');

// Public page where students find their own exam day, time, room and seat by student ID (no login).
// Only published (locked / closed) periods are shown. Rate limited per IP.
// /exam-schedule/{code} is one term's own link; /exam-schedule (no code) shows every recent published period.
Route::prefix('public/exam-schedule')->middleware('throttle:30,1')->group(function () {
    Route::post('/lookup', [PublicExamScheduleController::class, 'lookup']);
    Route::post('/search-name', [PublicExamScheduleController::class, 'searchName'])->middleware('throttle:exam-name-search');
    Route::get('/periods/{code}', [PublicExamScheduleController::class, 'period'])->where('code', '[A-Za-z0-9]{1,16}');
});

// Digital Docs portal (/docs): students sign in with their student ID and the shared default password
// (STUDENT_DOCS_PASSWORD, WU@123456 by default), send Drop Out / Long Leave requests and see
// their history. Signed in = the student's own token (student.portal), never a staff session.
// Rate limited per student ID and per IP (the `docs-portal` limiter, AppServiceProvider).
Route::prefix('public/docs')->middleware('throttle:docs-portal')->group(function () {
    Route::post('/login', [StudentPortalController::class, 'login']);
    Route::middleware('student.portal')->group(function () {
        Route::get('/me', [StudentPortalController::class, 'me']);
        Route::post('/logout', [StudentPortalController::class, 'logout']);
        Route::get('/requests', [StudentPortalController::class, 'requests']);
        Route::post('/requests', [StudentPortalController::class, 'store']);
        Route::get('/requests/{id}/attachment', [StudentPortalController::class, 'attachment'])->whereNumber('id');
    });
});

// What a request's QR code opens: the request's status, by its secret token. No sign-in. Rate limited per IP.
Route::get('/public/docs-check/{token}', [PublicRequestCheckController::class, 'show'])
    ->where('token', '[A-Za-z0-9]{40}')->middleware('throttle:60,1');

// Students' academic calendar (/my-calendar): the dates of their own batch, with their ID and password.
Route::middleware('throttle:id-portal')->prefix('public/academic-calendar')->group(function () {
    Route::post('/lookup', [PublicAcademicCalendarController::class, 'lookup']);
    Route::post('/password', [PublicAcademicCalendarController::class, 'changePassword']);
});
// A phone that signed in before. Limited by phone (its key), not by student ID: the request carries none.
Route::get('/public/academic-calendar/mine', [PublicAcademicCalendarController::class, 'mine'])->middleware('throttle:attendance');

// The students' start page (/home): office notices, opening hours and the absence rules. The same for everyone.
// A high limit: a whole campus can share one IP address.
Route::get('/public/student-home', PublicStudentHomeController::class)->middleware('throttle:600,1');

// Class attendance: the page the lecturer's QR code opens. The student signs in with their ID and the
// portal password on their one linked phone, then scans. Rate limited per phone / ID and per IP.
Route::prefix('public/attendance')->middleware('throttle:attendance')->group(function () {
    Route::post('/sign-in', [PublicAttendanceController::class, 'signIn']);
    Route::post('/scan', [PublicAttendanceController::class, 'scan']);
    Route::get('/report', [PublicAttendanceController::class, 'report']);
    Route::post('/report/download', [PublicAttendanceController::class, 'downloadReport']);
});

// Telegram calls this itself; the secret header set by `telegram:webhook` is what lets it in.
Route::post('/telegram/webhook', TelegramWebhookController::class)->middleware('throttle:300,1');

/*
| Every route below requires a signed-in, active user. Each menu's endpoints additionally require
| that menu's permission (config/permissions.php). The frontend hides menus the user cannot open,
| but this middleware is what actually enforces it.
*/
Route::middleware(['auth:sanctum', 'active'])->group(function () {
    Route::get('/user', fn (Request $request) => new CurrentUserResource($request->user()));

    Route::put('/user/password', [LecturerSessionController::class, 'changePassword'])->middleware('throttle:10,1');

    // REG-AWP annual work plan. Who may change a row is checked again by unit in the controller.
    Route::get('/awp/activities', [WorkPlanController::class, 'index'])->middleware('permission:awp.view');
    Route::get('/awp/people', [WorkPlanController::class, 'people'])->middleware('permission:awp.update');
    Route::get('/awp/alerts', [WorkPlanController::class, 'alerts'])->middleware('permission:awp.view');
    Route::get('/awp/summary', [WorkPlanController::class, 'summary'])->middleware('permission:awp.view');
    Route::post('/awp/activities', [WorkPlanController::class, 'store'])->middleware('permission:awp.update');
    Route::put('/awp/activities/{activity}', [WorkPlanController::class, 'update'])->middleware('permission:awp.update');
    Route::patch('/awp/activities/{activity}', [WorkPlanController::class, 'quick'])->middleware('permission:awp.update');
    Route::delete('/awp/activities/{activity}', [WorkPlanController::class, 'destroy'])->middleware('permission:awp.update');
    Route::get('/awp/export', [WorkPlanController::class, 'export'])->middleware('permission:awp.view');
    Route::post('/awp/import', [WorkPlanController::class, 'import'])->middleware('permission:awp.update');
    Route::get('/awp/focals', [WorkPlanController::class, 'focals'])->middleware('permission:awp.view');
    Route::put('/awp/focals/{unit}', [WorkPlanController::class, 'setFocal'])->whereNumber('unit')->middleware('permission:awp.view');
    Route::get('/awp/members', [WorkPlanController::class, 'members'])->middleware('permission:awp.view');
    Route::put('/awp/members/{user}', [WorkPlanController::class, 'assign'])->middleware('permission:awp.view');

    Route::get('/dashboard/summary', [DashboardController::class, 'summary'])->middleware('permission:dashboard.view');
    Route::get('/dashboard/students', [DashboardController::class, 'students'])->middleware('permission:dashboard.view');

    // ---- Student management ----------------------------------------------------------------

    // All dropdown values for the student form and filters.
    Route::get('/lookups', [LookupController::class, 'index'])
        ->middleware('permission:students.view|students.create|students.update|academic-setup.view|exam-periods.create|exam-periods.update|users.create|users.update|retakes.view|student-problems.view|student-moves.view|campus-transfers.view|audit-log.view|contracts.create');

    // Campus Transfer: one student to another campus of the school, and the history of every move.
    Route::get('/campus-transfers', [CampusTransferController::class, 'index'])->middleware('permission:campus-transfers.view');
    Route::get('/campus-transfers/export', [CampusTransferController::class, 'export'])->middleware('permission:campus-transfers.export');
    Route::get('/campus-transfers/student/{student}', [CampusTransferController::class, 'student'])->middleware('permission:campus-transfers.create');
    Route::post('/campus-transfers', [CampusTransferController::class, 'store'])->middleware('permission:campus-transfers.create');
    Route::get('/campus-transfers/{id}/registration', [CampusTransferController::class, 'registration'])->whereNumber('id')->middleware('permission:campus-transfers.create');
    Route::post('/campus-transfers/{id}/register', [CampusTransferController::class, 'register'])->whereNumber('id')->middleware('permission:campus-transfers.create');
    Route::delete('/campus-transfers/{id}/registration', [CampusTransferController::class, 'unregister'])->whereNumber('id')->middleware('permission:campus-transfers.delete');
    Route::delete('/campus-transfers/{id}', [CampusTransferController::class, 'destroy'])->whereNumber('id')->middleware('permission:campus-transfers.delete');

    // "Move students": one batch + year + semester to the next semester, all at once.
    Route::get('/student-moves/preview', [StudentMoveController::class, 'preview'])->middleware('permission:student-moves.view');
    Route::post('/student-moves', [StudentMoveController::class, 'store'])->middleware('permission:student-moves.create');

    // Excel import / export (same column layout as the registration office's sheet).
    Route::get('/students/export', [StudentImportExportController::class, 'export'])->middleware('permission:students.export');
    Route::get('/students/import/template', [StudentImportExportController::class, 'template'])->middleware('permission:students.import|students.export');
    Route::post('/students/import', [StudentImportExportController::class, 'import'])->middleware('permission:students.import');

    // Bulk actions on the ticked rows of the list. Declared before /students/{student}/... so
    // "bulk" is never read as a student id (POST /students/bulk/restore would match it otherwise).
    Route::post('/students/bulk/status', [StudentBulkController::class, 'status'])->middleware('permission:students.update');
    Route::post('/students/bulk/delete', [StudentBulkController::class, 'destroy'])->middleware('permission:students.delete');
    Route::post('/students/bulk/restore', [StudentBulkController::class, 'restore'])->middleware('permission:students.delete');

    Route::get('/students', [StudentController::class, 'index'])->middleware('permission:students.view');
    Route::post('/students', [StudentController::class, 'store'])->middleware('permission:students.create');
    Route::get('/students/{student}', [StudentController::class, 'show'])->middleware('permission:students.view');
    Route::put('/students/{student}', [StudentController::class, 'update'])->middleware('permission:students.update');
    Route::delete('/students/{student}', [StudentController::class, 'destroy'])->middleware('permission:students.delete');
    Route::post('/students/{student}/restore', [StudentController::class, 'restore'])->withTrashed()->middleware('permission:students.delete');
    Route::get('/students/{student}/activity', [StudentController::class, 'activity'])->middleware('permission:students.view');

    // Semester history (Y1S1, Y1S2 ...) and scholarships are part of editing a student.
    Route::scopeBindings()->group(function () {
        Route::get('/students/{student}/term-records', [StudentTermRecordController::class, 'index'])->middleware('permission:students.view');
        Route::post('/students/{student}/term-records', [StudentTermRecordController::class, 'store'])->middleware('permission:students.update');
        Route::put('/students/{student}/term-records/{termRecord}', [StudentTermRecordController::class, 'update'])->middleware('permission:students.update');
        Route::delete('/students/{student}/term-records/{termRecord}', [StudentTermRecordController::class, 'destroy'])->middleware('permission:students.update');

        // Subject scores (Certificate Affair). Viewing needs students.view, every change students.update.
        Route::get('/students/{student}/scores', [StudentScoreController::class, 'show'])->middleware('permission:students.view');
        Route::post('/students/{student}/scores/preview', [StudentScoreController::class, 'preview'])->middleware('permission:students.update');
        Route::put('/students/{student}/scores', [StudentScoreController::class, 'save'])->middleware('permission:students.update');
        Route::post('/students/{student}/scores/retake', [StudentScoreController::class, 'retake'])->middleware('permission:students.update');

        Route::post('/students/{student}/scholarships', [StudentScholarshipController::class, 'store'])->middleware('permission:students.update');
        Route::put('/students/{student}/scholarships/{scholarship}', [StudentScholarshipController::class, 'update'])->middleware('permission:students.update');
        Route::delete('/students/{student}/scholarships/{scholarship}', [StudentScholarshipController::class, 'destroy'])->middleware('permission:students.update');

        // Retake & Add Subject and Student's Problem: separate menus, not counted in official reports.
        Route::get('/students/{student}/retakes', [StudentRetakeController::class, 'forStudent'])->middleware('permission:retakes.view');
        Route::post('/students/{student}/retakes', [StudentRetakeController::class, 'store'])->middleware('permission:retakes.create');
        Route::put('/students/{student}/retakes/{retake}', [StudentRetakeController::class, 'update'])->middleware('permission:retakes.update');
        Route::delete('/students/{student}/retakes/{retake}', [StudentRetakeController::class, 'destroy'])->middleware('permission:retakes.delete');

        Route::get('/students/{student}/problems', [StudentProblemController::class, 'forStudent'])->middleware('permission:student-problems.view');
        Route::post('/students/{student}/problems', [StudentProblemController::class, 'store'])->middleware('permission:student-problems.create');
        Route::put('/students/{student}/problems/{problem}', [StudentProblemController::class, 'update'])->middleware('permission:student-problems.update');
        Route::delete('/students/{student}/problems/{problem}', [StudentProblemController::class, 'destroy'])->middleware('permission:student-problems.delete');
    });

    Route::get('/retakes', [StudentRetakeController::class, 'index'])->middleware('permission:retakes.view');
    Route::get('/retakes/subjects', [StudentRetakeController::class, 'subjects'])->middleware('permission:retakes.create|retakes.update');
    Route::post('/retakes/import', [StudentRetakeController::class, 'import'])->middleware('permission:retakes.create');
    // Student Home Page: what the office writes for the students' start page (/home).
    Route::get('/home-notices', [HomeNoticeController::class, 'index'])->middleware('permission:student-home.view');
    Route::get('/home-notices/export', [HomeNoticeController::class, 'export'])->middleware('permission:student-home.export');
    Route::post('/home-notices', [HomeNoticeController::class, 'store'])->middleware('permission:student-home.create');
    Route::put('/home-notices/{notice}', [HomeNoticeController::class, 'update'])->whereNumber('notice')->middleware('permission:student-home.update');
    Route::delete('/home-notices/{notice}', [HomeNoticeController::class, 'destroy'])->whereNumber('notice')->middleware('permission:student-home.delete');
    Route::get('/office-info', [OfficeInfoController::class, 'show'])->middleware('permission:student-home.view');
    Route::put('/office-info', [OfficeInfoController::class, 'update'])->middleware('permission:student-home.update');

    Route::get('/student-problems', [StudentProblemController::class, 'index'])->middleware('permission:student-problems.view');
    Route::post('/student-problems/import', [StudentProblemController::class, 'import'])->middleware('permission:student-problems.create');
    Route::get('/student-picker', [StudentPickerController::class, 'index'])
        ->middleware('permission:retakes.create|retakes.update|student-problems.create|student-problems.update|contracts.create|campus-transfers.create');

    // ---- ID cards ----------------------------------------------------------------------------
    Route::get('/id-cards', [IdCardController::class, 'index'])->middleware('permission:id-cards.view');
    Route::get('/id-cards/settings', [IdCardController::class, 'settings'])->middleware('permission:id-cards.view');
    Route::get('/id-cards/stats', [IdCardController::class, 'stats'])->middleware('permission:id-cards.view');
    Route::put('/id-cards/settings', [IdCardController::class, 'updateSettings'])->middleware('permission:id-cards.update');
    Route::get('/id-cards/export', [IdCardController::class, 'export'])->middleware('permission:id-cards.export');
    Route::post('/id-cards/output', [IdCardController::class, 'markOutput'])->middleware('permission:id-cards.export');
    Route::post('/id-cards/output/allow-again', [IdCardController::class, 'allowOutputAgain'])->middleware('permission:id-cards.update');
    Route::post('/id-cards/portal-sign-ins/reset', [IdCardController::class, 'resetManySignIns'])->middleware('permission:id-cards.update');
    Route::get('/id-cards/{student}/photo', [IdCardController::class, 'photo'])->whereNumber('student')->middleware('permission:id-cards.view');
    Route::get('/id-cards/{student}', [IdCardController::class, 'show'])->whereNumber('student')->middleware('permission:id-cards.view');
    Route::post('/id-cards/{student}/photo', [IdCardController::class, 'uploadPhoto'])->whereNumber('student')->middleware('permission:id-cards.update');
    Route::post('/id-cards/{student}/portal-sign-ins/reset', [IdCardController::class, 'resetSignIns'])->whereNumber('student')->middleware('permission:id-cards.update');
    Route::put('/id-cards/{student}/upload-pass', [IdCardController::class, 'uploadPass'])->whereNumber('student')->middleware('permission:id-cards.update');
    Route::delete('/id-cards/{student}/photo', [IdCardController::class, 'deletePhoto'])->whereNumber('student')->middleware('permission:id-cards.update');

    // ---- Attendance -----------------------------------------------------------------------------
    // view: see classes and sessions; update: open / close sessions, show the QR code, correct marks, fill
    // the class list; create: set up classes, campus locations, lecturer accounts and phone links;
    // delete: hide a class (soft delete), the office only, or remove a lecturer with no classes or exams. Lecturers (users linked to a lecturer) only reach
    // their own classes (AttendanceClass::visibleTo).
    Route::get('/attendance/summary', [AttendanceClassController::class, 'summary'])->middleware('permission:attendance.view');
    Route::get('/attendance/classes', [AttendanceClassController::class, 'index'])->middleware('permission:attendance.view');
    Route::post('/attendance/classes', [AttendanceClassController::class, 'store'])->middleware('permission:attendance.create');
    // Before {class}, which would read "deleted" as an ID.
    Route::get('/attendance/classes/deleted', [AttendanceClassController::class, 'deleted'])->middleware(['permission:attendance.create', 'permission:attendance.delete']);
    Route::put('/attendance/classes/{class}/restore', [AttendanceClassController::class, 'restore'])->whereNumber('class')->middleware(['permission:attendance.create', 'permission:attendance.delete']);
    Route::get('/attendance/classes/{class}', [AttendanceClassController::class, 'show'])->middleware('permission:attendance.view');
    Route::put('/attendance/classes/{class}', [AttendanceClassController::class, 'update'])->middleware('permission:attendance.create');
    Route::put('/attendance/classes/{class}/disabled', [AttendanceClassController::class, 'setDisabled'])->middleware('permission:attendance.create');
    Route::delete('/attendance/classes/{class}', [AttendanceClassController::class, 'destroy'])->middleware(['permission:attendance.create', 'permission:attendance.delete']);
    Route::get('/attendance/classes/{class}/export', [AttendanceClassController::class, 'export'])->middleware('permission:attendance.export');
    Route::post('/attendance/classes/{class}/fill', [AttendanceClassController::class, 'fill'])->middleware('permission:attendance.update');
    Route::post('/attendance/classes/{class}/students', [AttendanceClassController::class, 'addStudents'])->middleware('permission:attendance.create');
    Route::post('/attendance/classes/{class}/students/unlisted', [AttendanceClassController::class, 'addUnlisted'])->middleware('permission:attendance.create');
    Route::post('/attendance/classes/{class}/students/import', [AttendanceClassController::class, 'importStudents'])->middleware('permission:attendance.create');
    Route::get('/attendance/classes/{class}/candidates', [AttendanceClassController::class, 'candidates'])->middleware('permission:attendance.create');
    Route::put('/attendance/classes/{class}/lecturer', [AttendanceClassController::class, 'assignLecturer'])->middleware('permission:attendance.create');
    Route::get('/attendance/timetable', [AttendanceClassController::class, 'timetable'])->middleware('permission:attendance.create');
    Route::put('/attendance/classes/{class}/students/{student}/remark', [AttendanceClassController::class, 'remark'])->whereNumber('student')->middleware('permission:attendance.update');
    Route::delete('/attendance/classes/{class}/students/{student}', [AttendanceClassController::class, 'removeStudent'])->whereNumber('student')->middleware('permission:attendance.create');
    Route::post('/attendance/classes/{class}/sessions', [AttendanceSessionController::class, 'open'])->middleware('permission:attendance.update');
    Route::get('/attendance/sessions/{session}', [AttendanceSessionController::class, 'show'])->middleware('permission:attendance.view');
    Route::get('/attendance/sessions/{session}/qr', [AttendanceSessionController::class, 'qr'])->middleware('permission:attendance.update');
    Route::put('/attendance/sessions/{session}/day', [AttendanceSessionController::class, 'changeDay'])->middleware('permission:attendance.update');
    Route::put('/attendance/sessions/{session}/period', [AttendanceSessionController::class, 'choosePeriod'])->middleware('permission:attendance.update');
    Route::post('/attendance/sessions/{session}/close', [AttendanceSessionController::class, 'close'])->middleware('permission:attendance.update');
    Route::put('/attendance/sessions/{session}/students/{student}', [AttendanceSessionController::class, 'mark'])->whereNumber('student')->middleware('permission:attendance.update');
    Route::put('/attendance/sessions/{session}/students/{student}/rescan', [AttendanceSessionController::class, 'rescan'])->whereNumber('student')->middleware('permission:attendance.update');
    // A day without a QR code: the lecturer marks it only after the office unlocks it, with a reason.
    Route::post('/attendance/classes/{class}/unlocks', [AttendanceClassController::class, 'unlock'])->middleware('permission:attendance.create');
    Route::delete('/attendance/classes/{class}/unlocks', [AttendanceClassController::class, 'removeUnlock'])->middleware('permission:attendance.create');
    Route::put('/attendance/classes/{class}/students/{student}/note', [AttendanceClassController::class, 'studentNote'])->whereNumber('student')->middleware('permission:attendance.create');
    Route::post('/attendance/classes/{class}/sessions/by-hand', [AttendanceSessionController::class, 'addByHand'])->middleware('permission:attendance.update');
    Route::post('/attendance/sheets/import', [AttendanceClassController::class, 'importSheet'])->middleware('permission:attendance.create');
    Route::put('/attendance/sessions/{session}/rest', [AttendanceSessionController::class, 'markRest'])->middleware('permission:attendance.update');
    // E-Grade: lecturers for their own classes. Report cards show every subject of a student: office only.
    Route::get('/attendance/classes/{class}/grades', [GradeController::class, 'index'])->middleware('permission:attendance.view');
    Route::put('/attendance/classes/{class}/grade-max', [GradeController::class, 'updateMax'])->middleware('permission:attendance.update');
    Route::put('/attendance/classes/{class}/grades/{student}', [GradeController::class, 'update'])->whereNumber('student')->middleware('permission:attendance.update');
    Route::get('/attendance/report-cards', [GradeController::class, 'reportCards'])->middleware('permission:attendance.create');
    Route::post('/attendance/report-cards/{student}/sends', [GradeController::class, 'sendToParent'])->whereNumber('student')->middleware('permission:attendance.create');
    Route::get('/attendance/lecturers', [LecturerAccountController::class, 'index'])->middleware('permission:attendance.create');
    Route::post('/attendance/lecturers', [LecturerAccountController::class, 'store'])->middleware('permission:attendance.create');
    Route::put('/attendance/lecturers/{lecturer}', [LecturerAccountController::class, 'update'])->middleware('permission:attendance.create');
    Route::delete('/attendance/lecturers/{lecturer}', [LecturerAccountController::class, 'destroy'])->middleware('permission:attendance.delete');
    Route::get('/attendance/lecturers/template', [LecturerAccountController::class, 'template'])->middleware('permission:attendance.create');
    Route::post('/attendance/lecturers/import', [LecturerAccountController::class, 'import'])->middleware('permission:attendance.create');
    Route::post('/attendance/lecturers/{lecturer}/reset-password', [LecturerAccountController::class, 'resetPassword'])->middleware('permission:attendance.create');
    Route::post('/lecturer/photo', [LecturerPhotoController::class, 'store'])->middleware(['permission:attendance.view', 'throttle:10,1']);
    // Academic Calendar: whoever sees attendance (lecturers too) reads it; the office changes it.
    Route::get('/academic-calendar', [AcademicEventController::class, 'index'])->middleware('permission:attendance.view');
    Route::get('/academic-calendar/export', [AcademicEventController::class, 'export'])->middleware('permission:attendance.view');
    // Students' own sign-ins (calendar, check-in, Digital Docs): unlock or reset to the default password.
    Route::get('/student-accounts', [StudentAccountController::class, 'index'])->middleware('permission:attendance.create');
    Route::put('/student-accounts/{code}', [StudentAccountController::class, 'update'])->middleware('permission:attendance.create');
    Route::post('/academic-calendar', [AcademicEventController::class, 'store'])->middleware('permission:attendance.create');
    Route::post('/academic-calendar/import', [AcademicEventController::class, 'import'])->middleware('permission:attendance.create');
    Route::put('/academic-calendar/{event}', [AcademicEventController::class, 'update'])->whereNumber('event')->middleware('permission:attendance.create');
    Route::delete('/academic-calendar/{event}', [AcademicEventController::class, 'destroy'])->whereNumber('event')->middleware('permission:attendance.create');
    Route::post('/holidays', [HolidayController::class, 'store'])->middleware('permission:attendance.create');
    Route::put('/holidays/{holiday}', [HolidayController::class, 'update'])->whereNumber('holiday')->middleware('permission:attendance.create');
    Route::delete('/holidays/{holiday}', [HolidayController::class, 'destroy'])->whereNumber('holiday')->middleware('permission:attendance.create');
    Route::get('/attendance/terms', [AttendanceTermController::class, 'index'])->middleware('permission:attendance.create');
    Route::post('/attendance/terms', [AttendanceTermController::class, 'store'])->middleware('permission:attendance.create');
    Route::put('/attendance/terms/{term}', [AttendanceTermController::class, 'update'])->middleware('permission:attendance.create');
    Route::delete('/attendance/terms/{term}', [AttendanceTermController::class, 'destroy'])->middleware('permission:attendance.create');
    Route::get('/attendance/settings', [AttendanceSettingsController::class, 'show'])->middleware('permission:attendance.create');
    Route::put('/attendance/settings/lecturers/{lecturer}', [AttendanceSettingsController::class, 'linkLecturer'])->middleware('permission:attendance.create');
    Route::get('/attendance/devices/{code}', [AttendanceSettingsController::class, 'device'])->middleware('permission:attendance.create');
    Route::delete('/attendance/devices/{code}', [AttendanceSettingsController::class, 'unlinkDevice'])->middleware('permission:attendance.create');

    // ---- Monthly report ------------------------------------------------------------------------
    // Built from monthly snapshots of the student list; POST saves the list as it is now as a month.
    Route::get('/monthly-report', [MonthlyReportController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/monthly-report/export', [MonthlyReportController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/monthly-report/detail', [MonthlyReportController::class, 'detail'])->middleware('permission:monthly-report.view');
    Route::get('/monthly-report/trends', [MonthlyReportController::class, 'trends'])->middleware('permission:monthly-report.view');
    Route::get('/reports/monthly-statistics', [MonthlyStatisticsController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/reports/monthly-statistics/export', [MonthlyStatisticsController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/reports/monthly-letters', [MonthlyLettersController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/reports/monthly-letters/export', [MonthlyLettersController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/reports/enrollment-by-year', [EnrollmentByYearController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/reports/faculty-report/months', [EnrollmentByYearController::class, 'months'])->middleware('permission:monthly-report.view');
    Route::get('/reports/faculty-report/sheet', [EnrollmentByYearController::class, 'sheet'])->middleware('permission:monthly-report.view');
    Route::get('/reports/faculty-report/compare', [EnrollmentByYearController::class, 'compare'])->middleware('permission:monthly-report.view');
    Route::get('/reports/faculty-report/export', [EnrollmentByYearController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/reports/student-report', [StudentReportController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/reports/student-report/dashboard', [StudentReportController::class, 'dashboard'])->middleware('permission:monthly-report.view');
    Route::get('/reports/student-report/export', [StudentReportController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/reports/management-summary', [ManagementSummaryController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/reports/management-summary/export', [ManagementSummaryController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/reports/year-one', [DailyStatisticsController::class, 'board'])->middleware('permission:monthly-report.view');
    Route::put('/reports/year-one', [DailyStatisticsController::class, 'saveBoard'])->middleware('permission:monthly-report.update');
    Route::post('/reports/year-one/close', [DailyStatisticsController::class, 'closeSeason'])->middleware('permission:monthly-report.update');
    Route::post('/reports/year-one/reopen', [DailyStatisticsController::class, 'reopenSeason'])->middleware('permission:monthly-report.update');
    Route::get('/reports/daily-statistics', [DailyStatisticsController::class, 'daily'])->middleware('permission:monthly-report.view');
    Route::get('/reports/daily-statistics/day', [DailyStatisticsController::class, 'day'])->middleware('permission:monthly-report.view');
    Route::get('/reports/daily-statistics/day/export', [DailyStatisticsController::class, 'exportDay'])->middleware('permission:monthly-report.export');
    Route::get('/reports/daily-statistics/telegram', [DailyStatisticsController::class, 'telegram'])->middleware('permission:monthly-report.update');
    Route::put('/reports/daily-statistics/telegram', [DailyStatisticsController::class, 'saveTelegram'])->middleware('permission:monthly-report.update');
    Route::post('/reports/daily-statistics/telegram/send', [DailyStatisticsController::class, 'sendNow'])->middleware(['permission:monthly-report.update', 'throttle:6,1']);
    Route::get('/reports/segmentation', [SegmentationReportController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::get('/reports/segmentation/export', [SegmentationReportController::class, 'export'])->middleware('permission:monthly-report.export');
    Route::get('/reports/students-by-class', [StudentsByClassController::class, 'show'])->middleware('permission:monthly-report.view');
    Route::put('/reports/students-by-class/rooms', [StudentsByClassController::class, 'saveRoom'])->middleware('permission:monthly-report.update');
    Route::put('/monthly-report/colors', [MonthlyReportController::class, 'saveColors'])->middleware('permission:monthly-report.update');
    Route::post('/monthly-report/snapshots', [MonthlyReportController::class, 'store'])->middleware('permission:monthly-report.create');
    Route::delete('/monthly-report/snapshots/{month}', [MonthlyReportController::class, 'destroy'])
        ->where('month', '\\d{4}-\\d{2}')->middleware('permission:monthly-report.delete');

    // Academic Setup lists: campuses, faculties, majors, degree-types, shifts, batches, intakes,
    // academic-years, class-groups, options (Absent / PAID From ACC).
    // Export / import as Excel (every list), CSV (one list) or JSON (`php artisan setup:export` format).
    // Declared outside the {type} group so "export" is not read as a list name.
    Route::get('/setup-export', [SetupTransferController::class, 'export'])->middleware('permission:academic-setup.view');
    Route::post('/setup-import', [SetupTransferController::class, 'import'])->middleware('permission:academic-setup.create');
    Route::prefix('setup')->where(['type' => '[a-z-]+'])->group(function () {
        Route::get('/{type}', [SetupController::class, 'index'])->middleware('permission:academic-setup.view');
        Route::post('/{type}', [SetupController::class, 'store'])->middleware('permission:academic-setup.create');
        Route::put('/{type}/{id}', [SetupController::class, 'update'])->whereNumber('id')->middleware('permission:academic-setup.update');
        Route::delete('/{type}/{id}', [SetupController::class, 'destroy'])->whereNumber('id')->middleware('permission:academic-setup.delete');
    });

    // Academic Setup > Courses: the catalogue behind the score page's autocomplete. Standalone (no curriculum link).
    Route::get('/courses', [CourseController::class, 'index'])->middleware('permission:academic-setup.view');
    Route::post('/courses', [CourseController::class, 'store'])->middleware('permission:academic-setup.create');
    Route::post('/courses/import', [CourseController::class, 'import'])->middleware('permission:academic-setup.create');
    Route::put('/courses/{id}', [CourseController::class, 'update'])->whereNumber('id')->middleware('permission:academic-setup.update');
    Route::delete('/courses/{id}', [CourseController::class, 'destroy'])->whereNumber('id')->middleware('permission:academic-setup.delete');
    // Suggestions for the Code / Course title inputs: allowed to whoever can type scores.
    Route::get('/courses/search', [CourseController::class, 'search'])->middleware('permission:certificates.create|certificates.update');

    // Academic Setup > Foundation courses: the courses of each major's Foundation Certificate.
    Route::get('/foundation-courses/lists', [FoundationCourseController::class, 'lists'])->middleware('permission:academic-setup.view');
    Route::get('/foundation-courses', [FoundationCourseController::class, 'index'])->middleware('permission:academic-setup.view');
    Route::put('/foundation-courses', [FoundationCourseController::class, 'update'])->middleware('permission:academic-setup.update');

    // Academic Setup > Subjects (curriculum), listed by display_order. Declared outside the {type} group above.
    Route::get('/curriculum-subjects/template', [CurriculumSubjectController::class, 'template'])->middleware('permission:academic-setup.view');
    Route::post('/curriculum-subjects/import', [CurriculumSubjectController::class, 'import'])->middleware('permission:academic-setup.create');
    Route::get('/curriculum-subjects', [CurriculumSubjectController::class, 'index'])->middleware('permission:academic-setup.view');
    Route::post('/curriculum-subjects', [CurriculumSubjectController::class, 'store'])->middleware('permission:academic-setup.create');
    Route::put('/curriculum-subjects/{id}', [CurriculumSubjectController::class, 'update'])->whereNumber('id')->middleware('permission:academic-setup.update');
    Route::delete('/curriculum-subjects/{id}', [CurriculumSubjectController::class, 'destroy'])->whereNumber('id')->middleware('permission:academic-setup.delete');

    // ---- Outgoing Letters (លិខិតចុះលេខ) ------------------------------------------------------------------
    // No delete route on purpose: a letter number stays in the register (cancel it instead).
    // Letters staff search these records in "Take number", so listing/reading is open to letters.create as well.
    Route::get('/certificate-records', [CertificateRecordController::class, 'index'])->middleware('permission:certificates.view|letters.create');
    Route::get('/certificate-records/check-code', [CertificateRecordController::class, 'checkCode'])->middleware('permission:certificates.create|certificates.update');
    Route::get('/certificate-records/from-student', [CertificateRecordController::class, 'fromStudent'])->middleware('permission:certificates.create');
    Route::get('/certificate-records/setup-subjects', [CertificateRecordController::class, 'setupSubjects'])->middleware('permission:certificates.create|certificates.update');
    Route::get('/certificate-records/grade-scale', [CertificateRecordController::class, 'gradeScale'])->middleware('permission:certificates.create|certificates.update');
    Route::post('/certificate-records/preview', [CertificateRecordController::class, 'preview'])->middleware('permission:certificates.create|certificates.update');
    Route::post('/certificate-records', [CertificateRecordController::class, 'store'])->middleware('permission:certificates.create');
    Route::get('/certificate-records/{certificateRecord}', [CertificateRecordController::class, 'show'])->whereNumber('certificateRecord')->middleware('permission:certificates.view|letters.create');
    Route::put('/certificate-records/{certificateRecord}', [CertificateRecordController::class, 'update'])->whereNumber('certificateRecord')->middleware('permission:certificates.update');
    Route::delete('/certificate-records/{certificateRecord}', [CertificateRecordController::class, 'destroy'])->whereNumber('certificateRecord')->middleware('permission:certificates.delete');
    Route::get('/letters/export', [LetterController::class, 'export'])->middleware('permission:letters.export');
    Route::get('/letters/template', [LetterController::class, 'template'])->middleware('permission:letters.import|letters.export');
    Route::post('/letters/import', [LetterController::class, 'import'])->middleware('permission:letters.import');
    Route::get('/letters/one-time-check', [LetterController::class, 'oneTimeCheck'])->middleware('permission:letters.view');
    Route::get('/letters/numbering', [LetterController::class, 'numbering'])->middleware('permission:letters.view');
    Route::put('/letters/numbering', [LetterController::class, 'setStart'])->middleware('permission:letters.update');
    Route::get('/letters', [LetterController::class, 'index'])->middleware('permission:letters.view');
    Route::post('/letters', [LetterController::class, 'store'])->middleware('permission:letters.create');
    Route::get('/letters/{letter}', [LetterController::class, 'show'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::put('/letters/{letter}', [LetterController::class, 'update'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::get('/letters/{letter}/transcript', [LetterController::class, 'transcript'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::post('/letters/{letter}/transcript/print', [LetterController::class, 'printTranscript'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::post('/letters/{letter}/transcript/refresh', [LetterController::class, 'refreshTranscript'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::get('/letters/{letter}/status-certification', [LetterController::class, 'statusCertification'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::post('/letters/{letter}/status-certification/print', [LetterController::class, 'printStatusCertification'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::post('/letters/{letter}/status-certification/refresh', [LetterController::class, 'refreshStatusCertification'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::get('/letters/{letter}/provisional', [LetterController::class, 'provisional'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::post('/letters/{letter}/provisional/print', [LetterController::class, 'printProvisional'])->whereNumber('letter')->middleware('permission:letters.view');
    Route::post('/letters/{letter}/provisional/refresh', [LetterController::class, 'refreshProvisional'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::put('/letters/{letter}/provisional/exam-date', [LetterController::class, 'saveExamDate'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::put('/letters/{letter}/status', [LetterController::class, 'status'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::post('/letters/{letter}/cancel', [LetterController::class, 'cancel'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::put('/letters/{letter}/certificate-record', [LetterController::class, 'linkRecord'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::post('/letters/{letter}/reissue', [LetterController::class, 'requestReissue'])->whereNumber('letter')->middleware('permission:letters.update');
    Route::post('/letters/reissue-requests/{reissueRequest}/approve', [LetterController::class, 'approveReissue'])->whereNumber('reissueRequest')->middleware('permission:letters.approve_reissue');
    Route::post('/letters/reissue-requests/{reissueRequest}/reject', [LetterController::class, 'rejectReissue'])->whereNumber('reissueRequest')->middleware('permission:letters.approve_reissue');
    Route::get('/letters/{letter}/activity', [LetterController::class, 'activity'])->whereNumber('letter')->middleware('permission:letters.view');

    // ---- Exam management (retake exams) ----------------------------------------------------------

    // Exam Setup: lecturers, subjects, rooms. The rooms list is also read by the exam screens.
    Route::post('/exam-setup/lecturers/import', [ExamSetupController::class, 'importLecturers'])->middleware('permission:exam-setup.import');
    // Declared outside the {type} group so "export" is not read as a list name.
    Route::get('/exam-setup-export', [ExamSetupController::class, 'export'])->middleware('permission:exam-setup.export');
    Route::prefix('exam-setup')->where(['type' => 'lecturers|subjects|rooms'])->group(function () {
        Route::get('/{type}', [ExamSetupController::class, 'index'])->middleware('permission:exam-setup.view|exam-periods.view');
        Route::post('/{type}', [ExamSetupController::class, 'store'])->middleware('permission:exam-setup.create');
        Route::put('/{type}/{id}', [ExamSetupController::class, 'update'])->whereNumber('id')->middleware('permission:exam-setup.update');
        Route::delete('/{type}/{id}', [ExamSetupController::class, 'destroy'])->whereNumber('id')->middleware('permission:exam-setup.delete');
    });

    Route::get('/exam-import-template', [ExamPaymentController::class, 'template'])->middleware('permission:exam-periods.import');
    Route::get('/exam-periods', [ExamPeriodController::class, 'index'])->middleware('permission:exam-periods.view');
    Route::post('/exam-periods', [ExamPeriodController::class, 'store'])->middleware('permission:exam-periods.create');
    Route::get('/exam-periods/{period}', [ExamPeriodController::class, 'show'])->whereNumber('period')->middleware('permission:exam-periods.view');
    Route::put('/exam-periods/{period}', [ExamPeriodController::class, 'update'])->whereNumber('period')->middleware('permission:exam-periods.update');
    Route::delete('/exam-periods/{period}', [ExamPeriodController::class, 'destroy'])->whereNumber('period')->middleware('permission:exam-periods.delete');
    Route::put('/exam-periods/{period}/time-slots', [ExamPeriodController::class, 'saveTimeSlots'])->whereNumber('period')->middleware('permission:exam-periods.update');
    Route::put('/exam-periods/{period}/days', [ExamPeriodController::class, 'saveDays'])->whereNumber('period')->middleware('permission:exam-periods.update');

    Route::prefix('exam-periods/{period}')->whereNumber('period')->group(function () {
        // Student file import (dry_run=1 to review first) and payment verification.
        Route::post('/import', [ExamPaymentController::class, 'import'])->middleware('permission:exam-periods.import');
        Route::get('/candidates', [ExamPaymentController::class, 'candidates'])->middleware('permission:exam-periods.view');
        Route::post('/registrations', [ExamPaymentController::class, 'storeRegistration'])->middleware('permission:exam-periods.update');
        Route::put('/registrations/{registration}/payment', [ExamPaymentController::class, 'setPayment'])->whereNumber('registration')->middleware('permission:exam-periods.update');
        Route::put('/candidates/{candidate}', [ExamPaymentController::class, 'updateCandidate'])->whereNumber('candidate')->middleware('permission:exam-periods.update');
        Route::delete('/candidates/{candidate}', [ExamPaymentController::class, 'destroyCandidate'])->whereNumber('candidate')->middleware('permission:exam-periods.delete');
        Route::post('/candidates/{candidate}/pay-all', [ExamPaymentController::class, 'payAll'])->whereNumber('candidate')->middleware('permission:exam-periods.update');
        Route::delete('/registrations/{registration}', [ExamPaymentController::class, 'destroyRegistration'])->whereNumber('registration')->middleware('permission:exam-periods.delete');

        // Scheduling.
        Route::get('/board', [ExamScheduleController::class, 'board'])->middleware('permission:exam-periods.view');
        Route::get('/check', [ExamScheduleController::class, 'check'])->middleware('permission:exam-periods.view');
        Route::post('/place', [ExamScheduleController::class, 'place'])->middleware('permission:exam-periods.update');
        Route::delete('/assignments/{assignment}', [ExamScheduleController::class, 'unassign'])->whereNumber('assignment')->middleware('permission:exam-periods.update');
        Route::delete('/sections/{section}', [ExamScheduleController::class, 'removeSection'])->whereNumber('section')->middleware('permission:exam-periods.update');
        Route::post('/auto-schedule', [ExamScheduleController::class, 'autoSchedule'])->middleware('permission:exam-periods.update');
        Route::post('/lock', [ExamScheduleController::class, 'lock'])->middleware('permission:exam-periods.update');
        Route::post('/unlock', [ExamScheduleController::class, 'unlock'])->middleware('permission:exam-periods.update');
        Route::get('/late-additions', [ExamScheduleController::class, 'lateAdditions'])->middleware('permission:exam-periods.view');
        Route::post('/late-additions', [ExamScheduleController::class, 'addLate'])->middleware('permission:exam-periods.update');

        // Printing and Excel.
        Route::get('/rows', [ExamScheduleController::class, 'rows'])->middleware('permission:exam-periods.view');
        Route::get('/export/schedule', [ExamScheduleController::class, 'exportSchedule'])->middleware('permission:exam-periods.export');
        Route::get('/export/attendance', [ExamScheduleController::class, 'exportAttendance'])->middleware('permission:exam-periods.export');
        Route::get('/export/room', [ExamScheduleController::class, 'exportRoom'])->middleware('permission:exam-periods.export');
        Route::get('/export/score', [ExamScheduleController::class, 'exportScore'])->middleware('permission:exam-periods.export');
        Route::get('/export/roster', [ExamScheduleController::class, 'exportRoster'])->middleware('permission:exam-periods.export');
        Route::get('/export/attendance-summary', [ExamScheduleController::class, 'exportAttendanceSummary'])->middleware('permission:exam-periods.export');
        Route::get('/export/score-results', [ExamScheduleController::class, 'exportScoreResults'])->middleware('permission:exam-periods.export');
        Route::get('/export/attendance-results', [ExamScheduleController::class, 'exportAttendanceResults'])->middleware('permission:exam-periods.export');
        Route::get('/export/students', [ExamPaymentController::class, 'export'])->middleware('permission:exam-periods.export');

        // Attendance and the graders roster.
        Route::get('/sections', [ExamScheduleController::class, 'sections'])->middleware('permission:exam-periods.view');
        Route::get('/sections/{section}/attendance', [ExamScheduleController::class, 'attendance'])->whereNumber('section')->middleware('permission:exam-periods.view');
        Route::put('/sections/{section}/attendance', [ExamScheduleController::class, 'saveAttendance'])->whereNumber('section')->middleware('permission:exam-periods.update');
        Route::get('/sections/{section}/scores', [ExamScheduleController::class, 'scores'])->whereNumber('section')->middleware('permission:exam-periods.view');
        Route::put('/sections/{section}/scores', [ExamScheduleController::class, 'saveScores'])->whereNumber('section')->middleware('permission:exam-periods.update');
        Route::post('/sections/finalize-attendance', [ExamScheduleController::class, 'finalizeAttendance'])->middleware('permission:exam-periods.update');
        Route::get('/roster', [ExamScheduleController::class, 'roster'])->middleware('permission:exam-periods.view');
        Route::get('/attendance-summary', [ExamScheduleController::class, 'attendanceSummary'])->middleware('permission:exam-periods.view');
        Route::get('/lecturer-pay', [ExamScheduleController::class, 'lecturerPay'])->middleware('permission:exam-periods.view');
        Route::put('/lecturer-pay/price', [ExamScheduleController::class, 'saveLecturerPayPrice'])->middleware('permission:exam-periods.update');
        Route::put('/lecturer-pay/rate', [ExamScheduleController::class, 'saveLecturerPayRate'])->middleware('permission:exam-periods.update');
        Route::put('/lecturer-pay/signers', [ExamScheduleController::class, 'saveLecturerPaySigners'])->middleware('permission:exam-periods.update');
        Route::get('/export/lecturer-pay', [ExamScheduleController::class, 'exportLecturerPay'])->middleware('permission:exam-periods.export');
        Route::put('/days/{day}/lunar-date', [ExamScheduleController::class, 'saveLunarDate'])->whereNumber('day')->middleware('permission:exam-periods.update');
        Route::put('/roster-signers', [ExamScheduleController::class, 'saveRosterSigners'])->middleware('permission:exam-periods.update');
        Route::put('/score-due', [ExamScheduleController::class, 'saveScoreDue'])->middleware('permission:exam-periods.update');
        Route::put('/score-signers', [ExamScheduleController::class, 'saveScoreSigners'])->middleware('permission:exam-periods.update');
        Route::put('/payment-signers', [ExamScheduleController::class, 'savePaymentSigners'])->middleware('permission:exam-periods.update');
    });

    // ---- Digital Docs (requests students send from /docs) ------------------------------------------
    Route::get('/digital-docs/requests', [StudentRequestController::class, 'index'])->middleware('permission:digital-docs.view');
    Route::get('/digital-docs/requests/export', [StudentRequestController::class, 'export'])->middleware('permission:digital-docs.export');
    Route::get('/digital-docs/requests/{id}/attachment', [StudentRequestController::class, 'attachment'])->whereNumber('id')->middleware('permission:digital-docs.view');
    Route::put('/digital-docs/requests/{id}/decision', [StudentRequestController::class, 'decide'])->whereNumber('id')->middleware('permission:digital-docs.update');

    // ---- Digital Docs > Contract (student contracts staff make and print) -------------------------
    Route::get('/digital-docs/contracts', [StudentContractController::class, 'index'])->middleware('permission:contracts.view');
    Route::get('/digital-docs/contracts/export', [StudentContractController::class, 'export'])->middleware('permission:contracts.export');
    Route::get('/digital-docs/contracts/student/{student}', [StudentContractController::class, 'student'])->middleware('permission:contracts.create');
    Route::post('/digital-docs/contracts', [StudentContractController::class, 'store'])->middleware('permission:contracts.create');
    Route::get('/digital-docs/contracts/{id}', [StudentContractController::class, 'show'])->whereNumber('id')->middleware('permission:contracts.view');
    Route::get('/digital-docs/contracts/{id}/attachment', [StudentContractController::class, 'attachment'])->whereNumber('id')->middleware('permission:contracts.view');
    Route::delete('/digital-docs/contracts/{id}', [StudentContractController::class, 'destroy'])->whereNumber('id')->middleware('permission:contracts.delete');

    Route::prefix('admin')->group(function () {
        Route::get('/users', [UserController::class, 'index'])->middleware('permission:users.view');
        Route::post('/users', [UserController::class, 'store'])->middleware('permission:users.create');
        Route::put('/users/{user}', [UserController::class, 'update'])->middleware('permission:users.update');
        Route::delete('/users/{user}', [UserController::class, 'destroy'])->middleware('permission:users.delete');

        // The users screen needs the role list for its role picker.
        Route::get('/roles', [RoleController::class, 'index'])->middleware('permission:roles.view|users.create|users.update');
        Route::get('/permissions', [RoleController::class, 'catalog'])->middleware('permission:roles.view');
        Route::post('/roles', [RoleController::class, 'store'])->middleware('permission:roles.create');
        Route::put('/roles/{role}', [RoleController::class, 'update'])->middleware('permission:roles.update');
        Route::delete('/roles/{role}', [RoleController::class, 'destroy'])->middleware('permission:roles.delete');

        // Audit log: read only. Lines are written by the app itself and cannot be changed here.
        Route::get('/audit-logs', [AuditLogController::class, 'index'])->middleware('permission:audit-log.view');
        Route::get('/audit-logs/export', [AuditLogController::class, 'export'])->middleware('permission:audit-log.export');
        Route::get('/audit-logs/summary', [AuditLogController::class, 'summary'])->middleware('permission:audit-log.view');
    });
});
