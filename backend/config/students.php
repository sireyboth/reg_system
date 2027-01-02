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

    // A student's password for the academic calendar, attendance check-in and Digital Docs until they change it,
    // and how many wrong tries lock it (App\Services\Students\StudentSignIn).
    'student_default_password' => env('STUDENT_DEFAULT_PASSWORD', '123'),
    'student_max_failed_sign_ins' => 3,

    // Password every student uses on the ID card portal (/id-photo), together with their student ID.
    'portal_password' => env('STUDENT_PORTAL_PASSWORD', '123'),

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

    // Card artwork by degree type code (Academic Setup > Degree types): Master cards have a green header,
    // PhD cards a gold one. Any other degree, or none, gets the blue Bachelor card.
    'id_card_designs' => [
        'MAST' => 'master',
        'PHD' => 'phd',
    ],

    // After uploading a photo on the ID card portal, a student waits this many hours before they may
    // send another one, so the photo is not replaced again and again. The first photo is never held back.
    'portal_photo_wait_hours' => (int) env('STUDENT_PORTAL_PHOTO_WAIT_HOURS', 24),

    // How many times one student ID may sign in to the ID card portal. Refreshing the page does not count.
    // After that the sign-in is refused until the hours below have passed since the last sign-in, or until an
    // admin allows it again on the ID cards screen.
    'portal_sign_in_limit' => (int) env('STUDENT_PORTAL_SIGN_IN_LIMIT', 3),
    'portal_sign_in_reset_hours' => (int) env('STUDENT_PORTAL_SIGN_IN_RESET_HOURS', 12),

    // Month an academic year starts (10 = October, so 2026-2027 runs October 2026 to September 2027).
    // Staff enter only the years; the monthly report uses this to tell which academic year a month is in.
    'academic_year_start_month' => 10,

    // Student Report dashboard, semester view: the academic year is split into two halves of this many
    // months (Semester 1 = October to March, Semester 2 = April to September).
    'report_semester_months' => 6,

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
    // Segmentation Report: other ways a province has been typed (lower case) => its name in the Provinces list.
    'segmentation' => [
        'province_spellings' => ['mondolkiri' => 'Mondulkiri'],
        // Segmentation Report: which scholarship group a typed scholarship type belongs to (given by the registrar,
        // 2027-01-02). A type holding one of the words counts in that group; spaces and capitals do not matter.
        // Types in no group are printed under their own name.
        'scholarship_categories' => [
            'Ministry' => ['ministry', 'ក្រសួង'],
            'Chairman' => ['chairman', 'te laurent'],
            'Board' => ['board', 'suy rocher', 'yong panha'],
            'Lucky Draw' => ['lucky draw'],
        ],

        // One high school, typed several ways: the name printed => the other ways it was typed (asked for
        // 2027-01-02). Writing "វិ.", spaces, "ហស" for ហ៊ុនសែន and the like are already handled by the code.
        'school_names' => [
            'ជាស៊ីមសន្ធរម៉ុក' => ['ជាស៊ីមសន្ធម៉ុក', 'ជាស៊ីមសាន្ធរម៉ុក', 'ជាស៊ីមសន្ឌរម៉ុក', 'ស៊ីមសន្ធរម៉ុក', 'សន្ធរម៉ុក', 'ជសសន្ធរម៉ុក'],
            'ជាស៊ីមសាមគ្គី' => ['ជាស៊ីមសាមគ្គិ', 'ជាស៊ីមសាម្គី'],
            'ជាស៊ីមឈូកវ៉ា' => ['ជាស៊ិមឈូកវ៉ា', 'ឈូកវ៉ា'],
            'ជាស៊ីមកណ្តោលជ្រុំ' => ['ជាស៊ីមកណ្តាជ្រុំ', 'ជាស៊ីមកណ្តោជ្រុំ'],
            'ជាស៊ីមជ្រោយចង្វារ' => ['ជាស៊ីមជ្រោយចង្វា', 'ជាស៊ីមជ្រោយជង្វារ'],
            'ជាស៊ីមចំរើនរដ្ឋ' => ['ជាសុីមចំរើនរដ្ឋ'],
            'ជាស៊ីមត្បែងមានជ័យ' => ['ជាស៊ីមក្បែងមានជ័យ'],
            'ព្រះស៊ីសុវត្ថិ' => ['ព្រះស៊ីសុវត្តិ', 'ព្រះស៊ីសុវត្ត', 'ព្រះស៊ីសុវត្ថ', 'ព្រះស៊ីសុវិត្ថ', 'ព្រះសីសុវត្តិ', 'ព្រះសីសុវត្ថិ', 'ស៊ីសុវត្តិ'],
            'ឥន្ទ្រទេវី' => ['ឥទ្ទ្រទេវី', 'ឥន្ត្រទេវី'],
            'ប៊ែលធីអន្តរជាតិ' => ['ប៊ែលធី', 'ប៊ែលធីសាខាទី១៧', 'ប៊ែលធីសាខាទី៨', 'ប៊ែលធីអន្តរជាតិទី១៣', 'ប៊ែលធីអន្តរជាតិទី៣', 'ប៊ែលធីអន្តរជាតិទី១៩', 'ប៊ែលធី៧'],
            'សុវណ្ណភូមិ' => ['សុវណ្ណាភូមិ', 'សុវណ្នភូមិ', 'សុវណ្ណភូមិទី១០', 'សុវណ្ណភូមិទី១៦', 'សុវណ្ណភូមិទី២១', 'សុវណ្ណភូមិទី២៥', 'សុវណ្ណភូមិទី៧', 'សុវណ្ណាភូមិទី១៥', 'សុវណ្ណភូមិទួលគោក', 'សុវណ្ណាភូមិទួលគោក'],
            'វេស្ទើនអន្តរជាតិ' => ['វេស្ទើន', 'westerninternatinalschool'],
            'ពោធិ៍សាត់' => ['ពោធិសាត់', 'ពោធិរសាត់'],
            'ពញាក្រែក' => ['ពញាក្រៃក'],
            'ហ៊ុនសែនពញាក្រែក' => ['ហ៊ុនសែនពញ្ញាក្រែក'],
            'ហ៊ុនសែនពញាពន់' => ['ហ៊ុនសែនពញ្ញាពន់', 'ពញាពន់'],
            'ហ៊ុនសែនបុរី១០០ខ្នង' => ['ហ៊ុនសែនបូរី១០០ខ្នង', 'ហ៊ុនសែនបុរិ១០០ខ្នង', 'ហ៊ុនសែន១០០ខ្នង', 'បុរី១០០ខ្នង', 'បូរី១០០ខ្នង'],
            'ហ៊ុនសែនភ្នំពេញថ្មី' => ['ហ៊ុនសែនភ្នំពេញថ្មិ', 'ភ្នំពេញថ្មី', 'ភ្នំពេញថ្មិ', 'សម្តែចហ៊ុនសែនភ្នំពេញថ្មី'],
            'ហ៊ុនសែនជម្ពូវ័ន' => ['ជម្ពូវ័ន', 'ហ៊ុនសែនជម្ពូវ័ន្ត', 'ហ៊ុនសែនជម្ពូរវ័ន', 'ហ៊ុនសែនជម្ពូវន័'],
            'ហ៊ុនសែនចំការដូង' => ['ហ៊ុនសែនចំំការដូង'],
            'ហ៊ុនសែនចំការលើ' => ['ហ៊ុនសែនចម្ការលើ', 'ហ៊ុនសែនចំកាលើ'],
            'ហ៊ុនសែនអង្គស្នួល' => ['ហ៊ុនសែនអង្គស្នូល'],
            'អង្គស្នួល' => ['អង្គស្នូល'],
            'ហ៊ុនសែនប៊ុនរ៉ានីវត្តភ្នំ' => ['ប៊ុនរ៉ានីវត្តភ្នំ', 'បុនរ៉ានីវត្តមភ្នំ', 'ប់ុនរ៉ានីវត្តភ្នំ', 'ហ៊ុនប៊ុនរានីវត្តភ្នុំ', 'វត្តភ្នំ', 'ហ៊ុនសែនវត្តភ្នំ'],
            'ប៊ុនរ៉ានីហ៊ុនសែនមេមត់' => ['ប៊ុនរ៉ានីមេម៉ត់'],
            'ហ៊ុនសែនប៊ុនរ៉ានីផ្សារដើមថ្កូវ' => ['ផ្សារដើមថ្កូវ'],
            'ហ៊ុនសែនថ្នល់ទទឹង' => ['ហ៊ុនសែនថ្នលទទឹង', 'ថ្នល់ទទឹង'],
            'ហ៊ុនសែនកំពង់ពពិល' => ['ហ៊ុនសែនកំំពុងពពិល', 'ហ៊ុនសេនកំពន់ពពីល'],
            'ហ៊ុនសែនបាត់ដឹង' => ['ហ៊ុនសែនបាត់់ដឹង'],
            'ហ៊ុនសែនរលាប្អៀរ' => ['ហ៊ុនសែនរលាប្អៀង'],
            'ហ៊ុនសែនរលាប្អៀរត្បូង' => ['ហ៊ុនសែនរលាប្អៀងត្បូង', 'រលៀប្អៀរត្បូង'],
            'ហ៊ុនសែនសំពៅលូន' => ['ហ៊ុនសែនសំពៅពូន', 'ហ៊ុនសែនសំពីលូន', 'ហ៊ុនសែនតេជោហុនសែនសំពីលូន', 'សំពៅលូន'],
            'ហ៊ុនសែនសួង' => ['សួង'],
            'ហ៊ុនសែនឧត្តមានជ័យ' => ['ហ៊ុនសែនឧត្តរមានជ័យ'],
            'ហ៊ុនសែនស្គន់' => ['ស្គន់'],
            'ហ៊ុនសែនព្រះធម្មស្រះ' => ['ហ៊ុសែនព្រះធម្មស្រះ'],
            'ហ៊ុនសែនត្រពាំងឬស្សី' => ['ត្រពាំងឬស្សី'],
            'ហ៊ុនសែនជើងធ្នុក' => ['ជើងធ្នុក', 'ហ៊ុនសែនជើងឆ្នុក', 'ហ៊ុនសែនជើងឆ្លុក'],
            'ហ៊ុនសែនត្រើយស្លា' => ['ហ៊ុនសែនត្រេិយស្លា', 'សតហ៊ុនសែនត្រើយស្លា'],
            'ហ៊ុនសែនកំពង់ត្របែក' => ['ហ៊ុនសែនកំពង់់ត្របែក', 'សតជហ៊ុនសែនកំពង់ត្របែក'],
            'ជាស៊ីមកំពង់ត្រឡាច' => ['ជាសុីមកំពង់ត្រឡាច'],
            'មោងឬស្សី' => ['ម៉ោងឬស្សី'],
            'កំពង់ធំ' => ['កំពង់់ធំ'],
            'កំពង់ស្ពឺ' => ['កពង់ស្ពឺ'],
            'កំបូល' => ['កំំបូរ'],
            'កំពង់ត្រឡាច' => ['កំពុងត្រឡាច'],
            'ត្រែងត្រយឹង' => ['ត្រែងត្រឃឹង', 'ស្ទឹងត្រយឺង'],
            'ទួលទំពូង' => ['ទួលទំពួង'],
            'ទេពប្រណម្យ' => ['ទេពប្រណម', 'ទេពប្រលាម្យ'],
            'បឹងប្រិយ' => ['បឹងប្រិយ៍'],
            'បុសខ្នុរ' => ['បុសខ្នរ'],
            'ច្បារអំពៅ' => ['ច្បាអំពៅ'],
            'ចម្រើនវិជ្ជា' => ['ចម្រើនវិជ្ញា'],
            'ស្រះបន្ទាយ' => ['ស្រៈបន្ទាយ'],
            'ព្រៃព្នៅ' => ['ព្រៃកព្នៅ'],
            'ព្រះមុនីវង្ស' => ['ព្រះមុន្នីវង្ស'],
            'ព្រះយុគន្ធរ' => ['ព្រះយុគន្ធ'],
            'ព្រះរាជសម្ភារ' => ['ព្រះរាជសម្ភារៈ'],
            'អានក្តឹទន្ទឹម' => ['សុខអានក្តីទន្ទឹម'],
            'សុខអានប៉ោយចារ' => ['សុខអានប៉ោយចរ'],
            'រស្មីសោភ័ណ' => ['រស្មីសោភ័ណ្ឌ', 'រស្មីសោភណ្ឌ'],
            'មីគីវ៉េ' => ['មីគ៊ីវេ', 'ម៊ីគីវ៉េ', 'មាលគីវេ'],
            'មេតូឌីស្ទកម្ពុជា' => ['មេតូឌីសុកម្ពុជា'],
            'មេសរជ្រៃ' => ['មេសជ្រៃ'],
            'អាមេរិកាំងប្រ៊ីជ' => ['អាមេរិកប្រ៊ីជ', 'សាលារៀនអន្តរជាតិអាមេរិកាំងប្រ៊ិជ'],
            'អន្តរទ្វីបអាមេរិកាំង' => ['អន្តរទ្វីបអាមេរិកកាំង', 'អន្តរទ្វីបអាមេរិចកាំង'],
            'ម៉ាអាហាទហាជីហ្វីកក្រី' => ['ម៉ាអាហាងហាជីហ្វីកក្រី', 'ម៊ាអាហាទហានីហ្វីកក្រីធំវីក'],
            'ឥស្លាមព្រែកជ័រ' => ['ឥស្លាមព្រែកជ៊រ', 'ឥស្លាមព្រៃកជំរ', 'ឥស្លាមព្រៃកជ័រ'],
            'ហោណាំហុងព្រៃញា' => ['ហោណាំហុងព្រៃញ', 'ហេាណាំហុងព្រៃញ', 'ហោពាំហុងព្រៃញា'],
            'ហាចាន់ខាំ' => ['ហាឆាន់ខាំ'],
            'អូរតាប៉ោង' => ['អូរតោប៉ោង'],
            'អូរំាងឳ' => ['ហ៊ុនសែនអូរាំងឳ'],
            'ឧត្តមវិជ្ជា' => ['ឯកជនឧត្តមវិជ្ជា', 'ឧតម្តវិជ្ជា'],
            'ឧដុង្គ' => ['ឧដុង'],
            'វិចិត្រសិល្បៈ' => ['វិចិត្រសិល្បះ', 'សាលាមធ្យមវិចិត្រសិល្បះ'],
            'អេសអូអេសហ័រម៉ានម៉ៃន័រ' => ['អេសអូអេស', 'អេសអូអេសហ័រម៉ានម៉ៃន័រភ្នំពេញ', 'អេសអូអេសហ័រម៉ានម៉ៃរភ្នំពេញ', 'soshermanmeinerphnompenh', 'soshermannhmeinerschool'],
            'អេសអាយអេស' => ['ais', 'អេអាយអេស', 'ភីអេសអាយអេស', 'អន្តរជាតិអេសអាយអេស', 'អន្តរជាតិអាមេរិកកាំងais'],
        ],
    ],

    'monthly_report' => [
        // Degree types (by code) the reports include, in column order. Empty = every degree.
        'degree_codes' => ['BACH', 'ASSOC'],

        // Batches before this one (B20 and earlier) are folded away in the by-batch tables until asked for.
        // Totals still include them.
        'detail_from_batch' => 'B21',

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

        // Student Report (summary by campus and batch): the rows under "Drop-out total". Graduated is listed
        // there on the registrar's sheet, but is not part of 'drop' above.
        'left' => ['campus_move_out', 'deferred', 'dropout', 'graduated'],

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
    // Daily Statistics (asked for 2027-01-02): the Year 1 payment board and the day-by-day record.
    'daily_statistics' => [
        // Semester statuses counted as coming in and going out. Total in / Total out add each list.
        'in' => ['re_enrolled' => 'Re-enroll', 'transferred' => 'Transfer', 'campus_move_in' => 'Campus move in'],
        'out' => ['dropout' => 'Drop out', 'campus_move_out' => 'Campus move out', 'deferred' => 'Deferred'],
        // Batches before the chosen one shown on the Year 1 board.
        'previous_batches' => 3,
        // Phnom Penh time the day's figures are sent to Telegram.
        'send_at' => '21:00',
    ],

    // The Year 1 payment board, as the registrar's sheet (given 2027-01-02). What the office types on the
    // board ("Plan & dates") wins over the figures here.
    'year_one' => [
        // The columns the figures below belong to: the first campus whose code or English name is in `match`.
        'campuses' => [
            'toul_kork' => ['match' => ['Toul Kork', 'TK']],
            'smc' => ['match' => ['SMC', 'Stueng Mean Chey', 'Stoueng Mean Chey', 'Steung Mean Chey']],
            'takhmao' => ['match' => ['TKM', 'Takhmau', 'Takhmao', 'Ta Khmau']],
            'kampong_cham' => ['match' => ['KPC', 'Kampong Cham']],
        ],
        // The year printed for a batch without a start year: B24 = 2026.
        'year_of_batch_1' => 2003,
        // Earlier batches in Year 1: the registrar's own figures, as their records are not all in the system.
        'history' => [
            'B23' => ['toul_kork' => 1560, 'smc' => 1004, 'takhmao' => 396, 'kampong_cham' => 445],
            'B22' => ['toul_kork' => 1389, 'smc' => 959, 'takhmao' => 271, 'kampong_cham' => 459],
            'B21' => ['toul_kork' => 1629, 'smc' => 345, 'takhmao' => 201, 'kampong_cham' => 644],
        ],
        'plan' => [
            'B24' => ['toul_kork' => 1765, 'smc' => 1184, 'takhmao' => 555, 'kampong_cham' => 734],
        ],
        // First and second intake's first class day.
        'dates' => [
            'B24' => [
                'toul_kork' => ['2026-10-26', '2026-12-07'],
                'smc' => ['2026-10-26', '2026-12-07'],
                'takhmao' => ['2026-10-26', '2026-12-07'],
                'kampong_cham' => ['2026-09-21', '2026-12-07'],
            ],
        ],
    ],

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
        // Types of outgoing letter (Outgoing Letters register). Stored on a letter by code.
        'letter_type' => [
            'en' => 'Letter type', 'kh' => 'ប្រភេទលិខិត',
            'defaults' => [
                ['code' => 'transcript', 'name_en' => 'Transcript', 'name_kh' => 'ព្រឹត្តិប័ត្រពិន្ទុ'],
                ['code' => 'status_certification', 'name_en' => 'Status Certification', 'name_kh' => 'លិខិតបញ្ជាក់ការសិក្សា'],
                ['code' => 'foundation', 'name_en' => 'Foundation', 'name_kh' => 'សញ្ញាបត្រឆ្នាំមូលដ្ឋាន', 'is_one_time' => true],
                ['code' => 'pro_certificate_aa', 'name_en' => 'Pro. Certificate-AA', 'name_kh' => 'សញ្ញាបត្របណ្ដោះអាសន្ន AA', 'is_one_time' => true],
                ['code' => 'pro_certificate_ba', 'name_en' => 'Pro. Certificate-BA', 'name_kh' => 'សញ្ញាបត្របណ្ដោះអាសន្ន BA', 'is_one_time' => true],
                ['code' => 'original_certificate', 'name_en' => 'Original Certificate', 'name_kh' => 'សញ្ញាបត្របរិញ្ញាបត្រ', 'is_one_time' => true],
                ['code' => 'copy', 'name_en' => 'Copy', 'name_kh' => 'ច្បាប់ចម្លង'],
            ],
        ],
    ],

    // Subject results and GPA (see App\Services\Grading\GradingService). The letter / grade point scale
    // itself is the grade_scale table. These are the codes typed instead of a score.
    'grading' => [
        // No grade point: left out of GPA and out of credits completed.
        'special_codes' => ['R', 'S', 'U', 'W', 'WF', 'AUD', 'I', 'IP', 'WP', 'TR'],
        // Codes that count as a failed attempt, so the subject may be retaken (together with letter F).
        'failed_codes' => ['R', 'U', 'WF'],
        // Codes that do not hold back "scored_through": the semester still counts as scored while these are open.
        // S (satisfactory) and TR (transfer credit) also satisfy the subject; R, U, WF, AUD and F do not.
        'non_blocking_codes' => ['IP', 'WP', 'W', 'I'],
        'satisfied_codes' => ['S', 'TR'],
        // Lowest score that passes (letter D).
        'pass_score' => 50,
        // Subjects with is_special (internship, thesis...) may only sit in these semesters (Y4S1, Y4S2).
        'special_semesters' => [7, 8],
        'default_credits' => 3,
        'max_semester_no' => 8,
    ],

    // Certificates page: the degrees a certificate record can have, and how many semesters each has.
    // The record stores the typed word; anything that does not contain a key below counts as "degree not set".
    'certificates' => [
        'degrees' => [
            // en_print / kh: how the degree is written on a Status Certification ("Bachelor's Degree" / បរិញ្ញាបត្រ).
            'associate' => ['label' => 'Associate', 'semesters' => 4, 'en_print' => 'Associate', 'kh' => 'បរិញ្ញាបត្ររង'],
            'bachelor' => ['label' => 'Bachelor', 'semesters' => 8, 'en_print' => "Bachelor's", 'kh' => 'បរិញ្ញាបត្រ'],
        ],
    ],

    // Outgoing Letters register (លិខិតចុះលេខ).
    'letters' => [
        // Letter numbers restart at 1 each January. The year is read in Cambodian time, not the server's (UTC),
        // so a letter taken just after midnight on 1 January gets the new year.
        'timezone' => 'Asia/Phnom_Penh',

        // Who signs a letter: there are only these three people, so a position FIXES the name printed for it (the server
        // sets it, the form shows it locked). A position with no `name_en` would have its English name typed on the letter.
        // Anyone but the President signs "on behalf": the Khmer title gets the line below in front of their own title
        // (see LetterSigner::title). The letter still records who actually signed.
        'signer_positions' => [
            'president' => ['en' => 'President', 'kh' => 'សាកលវិទ្យាធិការ', 'name_en' => 'Kieng Rotana, Ph.D.', 'name_kh' => 'បណ្ឌិត កៀង រតនា', 'on_behalf' => false],
            'vice_president' => ['en' => 'Vice President', 'kh' => 'សាកលវិទ្យាធិការរង', 'name_en' => 'Im Saravuth', 'name_kh' => 'អ៊ឹម សារ៉ាវុធ', 'on_behalf' => true],
            'director' => ['en' => 'Director', 'kh' => 'នាយក', 'name_en' => 'Chheang Sokea', 'name_kh' => 'ឈាង សុខគា', 'on_behalf' => true],
        ],

        // Printed above the own Khmer title of everyone who signs for the President.
        'signer_on_behalf_prefix_kh' => 'ជ.សាកលវិទ្យាធិការ',

        // letter_type code of "Copy": such a letter also records which type it is a copy of.
        'copy_type' => 'copy',

        // status => label, and how the old sheet's Action / Remark columns show it.
        'statuses' => [
            'in_progress' => ['en' => 'In progress', 'action' => 'Inprogress', 'remark' => '50%'],
            'done' => ['en' => 'Done', 'action' => 'Done', 'remark' => '100%'],
            'cancelled' => ['en' => 'Cancelled', 'action' => 'Cancelled', 'remark' => ''],
            'reissue_pending' => ['en' => 'Reissue pending', 'action' => 'Reissue pending', 'remark' => ''],
            'replaced' => ['en' => 'Replaced', 'action' => 'Replaced', 'remark' => ''],
        ],

        // Documents issued only ONCE per certificate record are marked on the letter type itself (lookup_options.is_one_time:
        // Foundation, Pro. Certificate-AA, Pro. Certificate-BA, Original Certificate; AA and BA count separately).
        // The registrar decided which statuses mean "already issued": In progress (so two workers cannot both take a number),
        // Done, Reissue pending and Replaced (the document was issued; a reissue replaced it). Cancelled never counts.
        // A second one is only possible as a reissue, with the letters.reissue_one_time permission or an approved request.
        'blocking_statuses' => ['in_progress', 'done', 'reissue_pending', 'replaced'],

        // The live letter of a reissue chain (Replaced ones are history): used when linking old letters to records,
        // where one record must never end up with two live copies of the same one-time document.
        'live_statuses' => ['in_progress', 'done', 'reissue_pending'],

        // Short labels for the one-time badges on the Certificates list (the type's English name is used when missing).
        'one_time_badges' => ['foundation' => 'FND', 'pro_certificate_aa' => 'PRO-AA', 'pro_certificate_ba' => 'PRO-BA', 'original_certificate' => 'ORG'],

        // Types printed from the student's details: taking a number needs every required field below (a Copy of
        // one of these too). Other types (any added in Academic Setup) need none.
        'certificate_types' => ['transcript', 'status_certification', 'foundation', 'pro_certificate_aa', 'pro_certificate_ba', 'original_certificate'],

        // Why a one-time document may be reissued.
        'reissue_reasons' => ['lost' => 'Lost', 'damaged' => 'Damaged', 'mistake' => 'Mistake on document'],

        'languages' => ['english' => 'English', 'khmer' => 'Khmer'],

        // Words in the old sheet's "Other" column (upper case) and what they mean.
        'urgent_word' => 'ប្រញាប់',
    ],

    // The 25 provinces, Phnom Penh first then A-Z. Seeded by the provinces migration and AcademicSetupSeeder; after
    // that staff edit them in Academic Setup > Provinces. name_kh is the BARE name: the printed prefix is added by
    // App\Models\Province (one place), never stored.
    'provinces' => [
        ['code' => 'PHNOM_PENH', 'name_en' => 'Phnom Penh', 'name_kh' => 'ភ្នំពេញ', 'kind' => 'capital'],
        ['code' => 'BANTEAY_MEANCHEY', 'name_en' => 'Banteay Meanchey', 'name_kh' => 'បន្ទាយមានជ័យ', 'kind' => 'province'],
        ['code' => 'BATTAMBANG', 'name_en' => 'Battambang', 'name_kh' => 'បាត់ដំបង', 'kind' => 'province'],
        ['code' => 'KAMPONG_CHAM', 'name_en' => 'Kampong Cham', 'name_kh' => 'កំពង់ចាម', 'kind' => 'province'],
        ['code' => 'KAMPONG_CHHNANG', 'name_en' => 'Kampong Chhnang', 'name_kh' => 'កំពង់ឆ្នាំង', 'kind' => 'province'],
        ['code' => 'KAMPONG_SPEU', 'name_en' => 'Kampong Speu', 'name_kh' => 'កំពង់ស្ពឺ', 'kind' => 'province'],
        ['code' => 'KAMPONG_THOM', 'name_en' => 'Kampong Thom', 'name_kh' => 'កំពង់ធំ', 'kind' => 'province'],
        ['code' => 'KAMPOT', 'name_en' => 'Kampot', 'name_kh' => 'កំពត', 'kind' => 'province'],
        ['code' => 'KANDAL', 'name_en' => 'Kandal', 'name_kh' => 'កណ្ដាល', 'kind' => 'province'],
        ['code' => 'KEP', 'name_en' => 'Kep', 'name_kh' => 'កែប', 'kind' => 'province'],
        ['code' => 'KOH_KONG', 'name_en' => 'Koh Kong', 'name_kh' => 'កោះកុង', 'kind' => 'province'],
        ['code' => 'KRATIE', 'name_en' => 'Kratie', 'name_kh' => 'ក្រចេះ', 'kind' => 'province'],
        ['code' => 'MONDULKIRI', 'name_en' => 'Mondulkiri', 'name_kh' => 'មណ្ឌលគិរី', 'kind' => 'province'],
        ['code' => 'ODDAR_MEANCHEY', 'name_en' => 'Oddar Meanchey', 'name_kh' => 'ឧត្ដរមានជ័យ', 'kind' => 'province'],
        ['code' => 'PAILIN', 'name_en' => 'Pailin', 'name_kh' => 'ប៉ៃលិន', 'kind' => 'province'],
        ['code' => 'PREAH_SIHANOUK', 'name_en' => 'Preah Sihanouk', 'name_kh' => 'ព្រះសីហនុ', 'kind' => 'province'],
        ['code' => 'PREAH_VIHEAR', 'name_en' => 'Preah Vihear', 'name_kh' => 'ព្រះវិហារ', 'kind' => 'province'],
        ['code' => 'PREY_VENG', 'name_en' => 'Prey Veng', 'name_kh' => 'ព្រៃវែង', 'kind' => 'province'],
        ['code' => 'PURSAT', 'name_en' => 'Pursat', 'name_kh' => 'ពោធិ៍សាត់', 'kind' => 'province'],
        ['code' => 'RATANAKIRI', 'name_en' => 'Ratanakiri', 'name_kh' => 'រតនគិរី', 'kind' => 'province'],
        ['code' => 'SIEM_REAP', 'name_en' => 'Siem Reap', 'name_kh' => 'សៀមរាប', 'kind' => 'province'],
        ['code' => 'STUNG_TRENG', 'name_en' => 'Stung Treng', 'name_kh' => 'ស្ទឹងត្រែង', 'kind' => 'province'],
        ['code' => 'SVAY_RIENG', 'name_en' => 'Svay Rieng', 'name_kh' => 'ស្វាយរៀង', 'kind' => 'province'],
        ['code' => 'TAKEO', 'name_en' => 'Takeo', 'name_kh' => 'តាកែវ', 'kind' => 'province'],
        ['code' => 'TBONG_KHMUM', 'name_en' => 'Tbong Khmum', 'name_kh' => 'ត្បូងឃ្មុំ', 'kind' => 'province'],
    ],

];
