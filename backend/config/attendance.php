<?php

/*
|--------------------------------------------------------------------------
| Class attendance (QR scan)
|--------------------------------------------------------------------------
|
| The lecturer shows a QR code that changes every `qr_seconds`; the student scans it with the phone's
| camera, signed in with their student ID and the ID card portal password (students.portal_password)
| on the one phone their ID is linked to. A scan counts only from inside the campus circle.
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

    // Late: scanned more than this many minutes after the class start time (each class may change it).
    'late_after_minutes' => 20,

    // A session can be opened this many minutes before the class starts.
    'open_before_minutes' => 30,

    // Inside the campus: within this many metres of the campus location (each campus may change it).
    'campus_radius_m' => 100,

    // A phone location less exact than this is refused ("move near a window and try again"), so a
    // rough location cannot pass as inside the campus.
    'max_gps_accuracy_m' => 100,

    // Marks, with the letter the registrar's sheet uses. The scan gives P or L; closing the session gives U
    // to everyone who did not scan; the lecturer may change any mark (e.g. U to E for a sick letter).
    'statuses' => [
        'present' => ['letter' => 'P', 'en' => 'Present', 'kh' => 'វត្តមាន'],
        'late' => ['letter' => 'L', 'en' => 'Late', 'kh' => 'យឺត'],
        'excused' => ['letter' => 'E', 'en' => 'Excused', 'kh' => 'អវត្តមានមានច្បាប់'],
        'unexcused' => ['letter' => 'U', 'en' => 'Unexcused', 'kh' => 'អវត្តមានឥតច្បាប់'],
    ],

    // Attendance score on the sheet ("Total Score"): each mark is worth its weight, out of every period the
    // class has held so far, scaled to `max`. As on the registrar's sheet: 8 periods held, 6 P + 2 E = 8.75.
    // A period with no mark (e.g. before the student joined) scores 0.
    'score' => [
        'max' => 10,
        'weights' => ['present' => 1, 'late' => 1, 'excused' => 0.5, 'unexcused' => 0],
    ],

    // Absences in one class (Excused + Unexcused together; Late does not count), and what the registrar
    // does at each count, lowest first. A student is shown the highest rule they have reached.
    'absence_statuses' => ['excused', 'unexcused'],
    // The exported "Students' Attendance Sheet": the version printed under the motto (the registrar's
    // template version), and the short degree names of its Degree column, by degree type code.
    'sheet_version' => '4.1.5',
    'degree_short' => ['ASSOC' => 'AA', 'BACH' => 'BA', 'MAST' => 'MA', 'PHD' => 'PhD'],

    'absence_rules' => [
        ['from' => 6, 'key' => 'warning', 'en' => 'Warning', 'kh' => 'ព្រមាន'],
        ['from' => 13, 'key' => 'supplementary_exam', 'en' => 'Retake: 2nd supplementary exam', 'kh' => 'ប្រឡងសងលើកទី២'],
        ['from' => 16, 'key' => 'retake_course', 'en' => 'Retake the course', 'kh' => 'រៀនសងមុខវិជ្ជាឡើងវិញ'],
    ],

];
