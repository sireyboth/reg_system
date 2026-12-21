<?php

/*
|--------------------------------------------------------------------------
| Student management: fixed value lists
|--------------------------------------------------------------------------
|
| Values the code relies on live here. Lists staff should be able to change
| (Status, semester status, Absent, PAID From ACC, campuses, majors...) are
| database tables managed from the Academic Setup screens instead.
|
| Each entry: stored value => [en, kh] labels. `aliases` are extra spellings
| accepted by the Excel import.
|
*/

return [

    // Password every student uses on the ID card portal (/id-photo), together with their student ID.
    'portal_password' => env('STUDENT_PORTAL_PASSWORD', '123'),

    // Digital Docs portal (/docs): the password every student uses, together with their student ID.
    'docs_default_password' => env('STUDENT_DOCS_PASSWORD', 'WU@123456'),

    // How long a Digital Docs sign-in lasts (hours) before the student has to sign in again.
    'docs_session_hours' => (int) env('STUDENT_DOCS_SESSION_HOURS', 8),

    // Disk for Digital Docs files (Drop Out / Long Leave papers, contract score records). These are private documents: never a
    // public disk. Defaults to the bucket that keeps ID photos in production (STUDENT_PHOTO_DISK), and to
    // the private `local` disk in development, where photos use `public`.
    'docs_disk' => env('STUDENT_DOCS_DISK', env('STUDENT_PHOTO_DISK', 'public') === 'public' ? 'local' : env('STUDENT_PHOTO_DISK')),

    // Disk that keeps ID card photos. Locally `public` (storage/app/public). On Laravel Cloud set
    // STUDENT_PHOTO_DISK to the name of the attached bucket's disk: the server's own disk is wiped on deploy.
    'photo_disk' => env('STUDENT_PHOTO_DISK', 'public'),

    // How long a signed photo link from a bucket stays valid (minutes). Pages reload it well before then.
    'photo_url_minutes' => (int) env('STUDENT_PHOTO_URL_MINUTES', 120),

    // Address the ID card QR code opens (followed by /{token}): the public page that shows the card.
    // Defaults to the first frontend URL + /card. Changing it does not change cards already printed.
    'card_scan_url' => env('ID_CARD_SCAN_URL', rtrim(trim(explode(',', env('FRONTEND_URLS', 'http://localhost:3000'))[0]), '/').'/card'),

    // Highest year level / semester a term record may have (Y1S1 ... Y6S2).
    'max_year_level' => 6,
    'semesters_per_year' => 2,

    // Year level / semester columns of the Excel sheet (Y1S1 ... Y5S2).
    'sheet_year_levels' => 5,

    'genders' => [
        'M' => ['en' => 'Male', 'kh' => 'ប្រុស', 'aliases' => ['male', 'ប្រុស']],
        'F' => ['en' => 'Female', 'kh' => 'ស្រី', 'aliases' => ['female', 'ស្រី']],
    ],

    'marital_statuses' => [
        'single' => ['en' => 'Single', 'kh' => 'នៅលីវ', 'aliases' => []],
        'married' => ['en' => 'Married', 'kh' => 'រៀបការ', 'aliases' => []],
        'other' => ['en' => 'Other', 'kh' => 'ផ្សេងៗ', 'aliases' => []],
    ],

    // ប្រភេទថ្នាក់ (high school stream)
    'high_school_tracks' => [
        'science' => ['en' => 'Science', 'kh' => 'វិទ្យាសាស្ត្រ', 'aliases' => ['វិទ្យាសាស្រ្ត']],
        'social' => ['en' => 'Social science', 'kh' => 'វិទ្យាសាស្ត្រសង្គម', 'aliases' => ['វិទ្យាសាស្រ្តសង្គម']],
        'none' => ['en' => 'Not separated', 'kh' => 'មិនមានបែងចែក', 'aliases' => []],
        'vocational' => ['en' => 'Vocational', 'kh' => 'វិជ្ជាជីវៈ', 'aliases' => ['វិជ្ជាជីវៈកម្រិត៣']],
        'other' => ['en' => 'Other', 'kh' => 'ផ្សេងៗ', 'aliases' => []],
    ],

    // លទ្ធផលជាប់/ធ្លាក់ (grade 12 exam result)
    'exam_results' => [
        'pass' => ['en' => 'Pass Bac II', 'kh' => 'ជាប់', 'aliases' => ['pass']],
        'fail' => ['en' => 'Fail Bac II', 'kh' => 'ធ្លាក់', 'aliases' => ['fail']],
    ],

    // និន្ទេស
    'exam_grades' => ['A', 'B', 'C', 'D', 'E', 'F', 'AUTO'],

    // Scholarship granted by: ក្រសួង / សម្តេច / សាលា / other
    'scholarship_sources' => [
        'ministry' => ['en' => 'Ministry', 'kh' => 'ក្រសួង', 'aliases' => []],
        'samdech' => ['en' => 'Samdech', 'kh' => 'សម្តេច', 'aliases' => []],
        'school' => ['en' => 'University', 'kh' => 'សាលា', 'aliases' => []],
        'other' => ['en' => 'Other', 'kh' => 'ផ្សេងៗ', 'aliases' => []],
    ],

    // Retake & Add Subject lines (student_retakes.type). A subject studied again with another batch's
    // class is recorded here, never as a second registration, and is not counted in the reports.
    // Year levels run 1..sheet_year_levels (Year 1-5), as in the registrar's sheet.
    'retake_types' => [
        'retake' => ['en' => 'Retake Subject', 'kh' => 'រៀនសងមុខវិជ្ជា'],
        'add' => ['en' => 'Add Subject', 'kh' => 'បន្ថែមមុខវិជ្ជា'],
    ],

    // Majors renamed from B24 on: older batches keep studying under the old name (registrar, 2026-12-21).
    // The registrar's sheets write the new name for every batch, so the Excel import puts a student of one of
    // these batches under the old major instead. Matched by batch code / name and major English name, case ignored.
    'legacy_major_names' => [
        'batches' => ['B19', 'B20', 'B21', 'B22', 'B23'],
        'names' => [
            // new name => old name
            'Computer Networking and Cybersecurity' => 'Computer Networking',
            'Teaching English to Speakers of Other Languages' => 'TESOL',
            'Hotel Tourism Management' => 'Tourism',
        ],
    ],

    // Monthly report. A student is counted by the status of their current semester (term_status).
    // Codes are read when the report is shown, so a change here also applies to months already saved.
    'monthly_report' => [
        // Degree types (by code) the reports include, in column order. Empty = every degree.
        'degree_codes' => ['BACH', 'ASSOC'],

        // Active (accumulated): studying this month. Its parts are shown too: re-enrolled, campus move in,
        // and, of the active students, those transferred in and those unpaid.
        // "Transferred" means transferred IN from another school (registrar confirmed 2026-12-17), so it is Active.
        'active' => ['active', 're_enrolled', 'campus_move_in', 'unpaid', 'transferred'],

        // Transferred in from another school: this semester status, or a transfer record on the student.
        'transferred' => ['transferred'],

        // Unpaid = semester status "Unpaid" (part of Active), as in the registrar's Excel sheet.
        // "PAID From ACC" (the payment plan) does NOT decide this: a blank one is still a normal Active student.
        // Paid = the other Active students.
        'unpaid' => ['unpaid'],

        // Drop (accumulated): not studying any more this month.
        'drop' => ['campus_move_out', 'deferred', 'dropout'],

        // Each part counted on its own.
        'term_statuses' => [
            're_enrolled' => ['re_enrolled'],
            'campus_move_in' => ['campus_move_in'],
            'campus_move_out' => ['campus_move_out'],
            'deferred' => ['deferred'],
            'dropout' => ['dropout'],
        ],
    ],

    // Semester statuses that count as one "ACTIVE" student on the dashboard (and the `term_status=active_group` filter).
    'active_term_statuses' => ['active', 'campus_move_in', 're_enrolled', 'unpaid', 'transferred'],

    // Editable select lists stored in the lookup_options table, keyed by type.
    // `defaults` are seeded once; staff can rename, add or deactivate them afterwards.
    'option_types' => [
        'student_status' => [
            'en' => 'Status', 'kh' => 'ស្ថានភាព',
            'defaults' => [
                ['code' => 'new', 'name_en' => 'New', 'name_kh' => 'ថ្មី'],
                ['code' => 'old', 'name_en' => 'Old', 'name_kh' => 'ចាស់'],
            ],
        ],
        'term_status' => [
            'en' => 'Semester status', 'kh' => 'ស្ថានភាពឆមាស',
            'defaults' => [
                ['code' => 'active', 'name_en' => 'Active', 'name_kh' => 'កំពុងសិក្សា'],
                ['code' => 'retake_subject', 'name_en' => 'Retake Subject', 'name_kh' => 'រៀនសងមុខវិជ្ជា'],
                ['code' => 'add_subject', 'name_en' => 'Add Subject', 'name_kh' => 'បន្ថែមមុខវិជ្ជា'],
                ['code' => 're_enrolled', 'name_en' => 'Re-enrolled', 'name_kh' => 'ចុះឈ្មោះឡើងវិញ'],
                ['code' => 'unpaid', 'name_en' => 'Unpaid', 'name_kh' => 'មិនទាន់បង់ប្រាក់'],
                ['code' => 'campus_move_in', 'name_en' => 'Campus Move In', 'name_kh' => 'ផ្ទេរចូលសាខា'],
                ['code' => 'campus_move_out', 'name_en' => 'Campus Move Out', 'name_kh' => 'ផ្ទេរចេញសាខា'],
                ['code' => 'deferred', 'name_en' => 'Deferred', 'name_kh' => 'ពន្យារការសិក្សា'],
                ['code' => 'dropout', 'name_en' => 'Dropout', 'name_kh' => 'បោះបង់ការសិក្សា'],
                ['code' => 'graduated', 'name_en' => 'Graduated', 'name_kh' => 'បញ្ចប់ការសិក្សា'],
                ['code' => 'other', 'name_en' => 'Other', 'name_kh' => 'ផ្សេងៗ'],
            ],
        ],
        'absent' => [
            'en' => 'Absent', 'kh' => 'អវត្តមាន',
            'defaults' => [
                ['code' => 'absent', 'name_en' => 'Absent', 'name_kh' => 'អវត្តមាន'],
            ],
        ],
        'paid_from_acc' => [
            'en' => 'PAID From ACC', 'kh' => 'បង់ប្រាក់ (គណនេយ្យ)',
            'defaults' => [
                ['code' => 'semester', 'name_en' => 'Semester', 'name_kh' => 'ឆមាស'],
                ['code' => 'yearly', 'name_en' => 'Yearly', 'name_kh' => 'ប្រចាំឆ្នាំ'],
            ],
        ],
        // Accounting's decision on a dropout / deferral / move / out / graduation.
        'account_approval' => [
            'en' => 'Account Approved', 'kh' => 'គណនេយ្យអនុម័ត',
            'defaults' => [
                ['code' => 'approved', 'name_en' => 'Approved', 'name_kh' => 'អនុម័ត'],
                ['code' => 'not_approved', 'name_en' => 'Not approved', 'name_kh' => 'មិនអនុម័ត'],
            ],
        ],
    ],

];
