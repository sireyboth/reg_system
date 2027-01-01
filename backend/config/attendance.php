<?php

/*
|--------------------------------------------------------------------------
| Class attendance (QR scan), E-Grade and report card
|--------------------------------------------------------------------------
|
| The lecturer shows a QR code that changes every `qr_seconds`; the student scans it with the phone's
| camera and, the first time, types only their student ID. It is linked
| to the one phone their ID is linked to (and that phone works for no other ID). No location is asked: the short life of the code and the one
| phone per student are what stop a student from checking in for a friend.
|
*/

return [

    // Page the attendance QR code opens (followed by /{session code}?t=...). Defaults to the first
    // frontend URL + /attend, like the ID card QR (students.card_scan_url).
    'scan_url' => env('ATTENDANCE_SCAN_URL', rtrim(trim(explode(',', env('FRONTEND_URLS', 'http://localhost:3000'))[0]), '/').'/attend'),

    // Class times (start time, "today") are local time. The app itself stores times in UTC.
    'timezone' => env('ATTENDANCE_TIMEZONE', 'Asia/Phnom_Penh'),

    // The QR code on the lecturer's screen changes this often. A photo of it sent to a friend stops
    // working soon after.
    'qr_seconds' => 30,

    // Earlier QR codes still accepted, for a slow phone or network: 1 = the code shown just before.
    'qr_grace_steps' => 1,

    // A class day has this many sessions (each marked on its own): 3 hours = 2 sessions of 90 minutes.
    'periods_per_meeting' => 2,

    // The registrar's teaching load (confirmed 2026-12-27): a class meets on one day a week, 2 sessions, and its
    // attendance list holds 30 sessions in a semester, make-up and substitute days included. A lecturer may teach
    // several classes; each has its own list.
    'days_per_week' => 1,
    'sessions_per_semester' => 30,

    // Late: scanned more than this many minutes after the QR code of that session was first shown.
    'late_after_minutes' => 15,

    // Suggested class time of each shift (shift code => start, end), so nobody has to type it.
    'shift_times' => [
        'MOR' => ['08:00', '11:00'],
        'AFT' => ['13:30', '16:30'],
        'EVE' => ['17:30', '20:30'],
        'WKD' => ['08:00', '11:00'],
    ],

    // Put on a class list by itself: a student with one of these statuses in the class's semester. Retake Subject,
    // Add Subject and Transferred students are added by hand by the office (registrar, 2026-12-26).
    // Unpaid (students.monthly_report.unpaid) is listed, but cannot scan and the lecturer cannot mark them.
    'auto_statuses' => ['active', 're_enrolled', 'campus_move_in', 'unpaid'],

    // The QR code may be shown from this many minutes before the class until it ends. Outside that, or on another
    // date, the lecturer says what changed and why first.
    'open_early_minutes' => 30,

    // A class held on another date than the schedule says. The lecturer must say which it was; it is printed next to
    // the date on the attendance sheet, the E-Grade and the student's report. It never changes the score.
    'day_kinds' => [
        'makeup' => ['en' => 'Make-up', 'kh' => 'រៀនសង'],
        'substitute' => ['en' => 'Substitute', 'kh' => 'បង្រៀនជំនួស'],
        'time_change' => ['en' => 'Changed time', 'kh' => 'ប្ដូរម៉ោង'],
    ],

    // Marks, with the letter the registrar's sheet uses. The scan gives P or L; closing the session gives U
    // to everyone who did not scan; the lecturer may change any mark (e.g. U to E for a sick letter).
    'statuses' => [
        'present' => ['letter' => 'P', 'en' => 'Present', 'kh' => 'វត្តមាន'],
        'late' => ['letter' => 'L', 'en' => 'Late', 'kh' => 'យឺត'],
        'excused' => ['letter' => 'E', 'en' => 'Excused', 'kh' => 'អវត្តមានមានច្បាប់'],
        'unexcused' => ['letter' => 'U', 'en' => 'Unexcused', 'kh' => 'អវត្តមានឥតច្បាប់'],
    ],

    // Attendance score, confirmed by the registrar on 2026-12-25: P = +1, E = +0.5, U = -1, and every 3 L = -1
    // (1 or 2 L lose nothing: the student was in class, so an L earns its point like a P). Out of the student's
    // own marks, so it counts from the day they joined the class; scaled to `max`, never below 0.
    'score' => [
        'max' => 10,
        'weights' => ['present' => 1, 'late' => 1, 'excused' => 0.5, 'unexcused' => -1],
        'late_group' => 3,
        'late_group_penalty' => 1,
    ],

    // Absences in one class (Excused + Unexcused together; Late does not count), and what the registrar
    // does at each count, lowest first. A student is shown the highest rule they have reached. An alert only
    // informs: the student can still scan and attend.
    'absence_statuses' => ['excused', 'unexcused'],
    'absence_rules' => [
        ['from' => 6, 'key' => 'warning', 'en' => 'Warning', 'kh' => 'ព្រមាន'],
        ['from' => 10, 'key' => 'second_warning', 'en' => '2nd warning', 'kh' => 'ព្រមានលើកទី២'],
        ['from' => 13, 'key' => 'supplementary_exam', 'en' => '2nd supplementary exam', 'kh' => 'ប្រឡងសងលើកទី២'],
        ['from' => 16, 'key' => 'retake_course', 'en' => 'Retake the course', 'kh' => 'រៀនសងមុខវិជ្ជាឡើងវិញ'],
    ],

    // E-Grade: the most each part can give (100 together). This is the standard; a lecturer may set another split
    // for their class (attendance_classes.grade_max), always 100 in total. Homework / test / quiz = the average of the
    // scores typed so far (up to 3).
    'grade_max' => ['attendance' => 10, 'homework' => 10, 'assignment' => 15, 'midterm' => 15, 'final' => 50],

    // A student may download their own report card this many times in one semester. Staff have no limit.
    'student_report_downloads' => 3,

    // The exported sheets: the version printed under the motto (the registrar's template version), and the
    // short degree names of the Degree column, by degree type code.
    'sheet_version' => '4.1.5',
    'degree_short' => ['ASSOC' => 'AA', 'BACH' => 'BA', 'MAST' => 'MA', 'PHD' => 'PhD'],

    // Lecturer accounts: sign in with the lecturer ID. They may keep this first password (registrar, 2026-12-26) or
    // choose their own. After this many wrong passwords the account is locked until the office resets it.
    'lecturer_default_password' => env('LECTURER_DEFAULT_PASSWORD', '123'),
    'lecturer_max_failed_sign_ins' => 5,

    // Lecturers whose name is spelled another way on their attendance sheet: sheet => system. Each one was confirmed
    // by the registrar as the same person (2027-01-01); never add a name only because it looks alike.
    'lecturer_spellings' => [
        'KEO BANDITH' => 'KEO BUNDITH',
        'PEICH SEIHA' => 'PEICH SIHA',
        'SENG SIPHAVATEY' => 'SENH SIPHAVATEY',
        'GALANG JAY-AR' => 'JAY AR BUENAVENTURA GALANG',
        'MOHAMED MAHMOOD' => 'AHMED ALMHBOOB MOHAMED MAHMOOD',
    ],

    // Students of this shift follow the weekend (WK) dates of the academic calendar; all others the weekday (WD) ones.
    'weekend_shift_code' => 'WKD',
];
