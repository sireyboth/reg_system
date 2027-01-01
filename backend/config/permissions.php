<?php

/*
|--------------------------------------------------------------------------
| Menu permission catalog
|--------------------------------------------------------------------------
|
| Every menu in the frontend sidebar has an entry here. Each action becomes a
| permission key "<menu>.<action>" (for example "users.create"). Roles are given
| permissions, users are given roles.
|
| After changing this file run:  php artisan permissions:sync
|
| The frontend sidebar (src/config/navigation.ts) refers to these keys, and the
| API routes (routes/api.php) enforce them with the "permission:" middleware.
|
*/

return [

    'menus' => [
        // view: the whole plan and its report; update: change the activities of one's own unit.
        'awp' => [
            'label' => 'REG-AWP',
            'group' => 'REG-AWP',
            'actions' => ['view', 'update'],
        ],
        'dashboard' => [
            'label' => 'Dashboard',
            'group' => 'Main',
            'actions' => ['view'],
        ],
        'students' => [
            'label' => 'Students',
            'group' => 'Student Management',
            'actions' => ['view', 'create', 'update', 'delete', 'import', 'export'],
        ],
        'academic-setup' => [
            'label' => 'Academic Setup',
            'group' => 'Student Management',
            'actions' => ['view', 'create', 'update', 'delete'],
        ],
        'id-cards' => [
            'label' => 'ID Cards',
            'group' => 'Student Management',
            // view: open the page and preview cards, update: upload/remove a photo, export: print cards
            'actions' => ['view', 'update', 'export'],
        ],
        // Kept apart from the student list: retakes / added subjects and problem notes are linked to a
        // student but are not registrations and are not counted in the reports.
        // Bulk "next semester" for one batch + year + semester. view: open the page and preview,
        // create: add the new semester to the students.
        'student-moves' => [
            'label' => 'Move Students',
            'group' => 'Student Management',
            'actions' => ['view', 'create'],
        ],
        // A student moves to another campus of the school. view: the list and history, create: transfer a
        // student, delete: undo a transfer made by mistake, export: Excel list
        'campus-transfers' => [
            'label' => 'Campus Transfer',
            'group' => 'Student Management',
            'actions' => ['view', 'create', 'delete', 'export'],
        ],
        'retakes' => [
            'label' => 'Retake & Add Subject',
            'group' => 'Student Management',
            'actions' => ['view', 'create', 'update', 'delete'],
        ],
        'student-problems' => [
            'label' => "Student's Problem",
            'group' => 'Student Management',
            'actions' => ['view', 'create', 'update', 'delete'],
        ],
        // What the office writes for the students' start page (/home). view: open the page, create / update /
        // delete: notices, update: also the opening hours and place, export: Excel list
        'student-home' => [
            'label' => 'Student Home Page',
            'group' => 'Student Management',
            'actions' => ['view', 'create', 'update', 'delete', 'export'],
        ],
        'monthly-report' => [
            'label' => 'Monthly Report',
            'group' => 'Reports',
            // view: open the reports, create: save (or re-save) a month, update: change chart colours,
            // delete: remove a saved month, export: Excel
            'actions' => ['view', 'create', 'update', 'delete', 'export'],
        ],
        'attendance' => [
            'label' => 'Attendance',
            'group' => 'Student Management',
            // view: classes and sessions; update: open / close a session, show the QR code, correct marks,
            // fill the class list (what a lecturer needs); create: set up classes, campus locations,
            // lecturer accounts, students' phone links; delete: hide a class (soft delete, needs create too), or remove
            // a lecturer with no classes or exams;
            // export: attendance sheets. A user linked to a lecturer only reaches that lecturer's classes.
            'actions' => ['view', 'create', 'update', 'delete', 'export'],
        ],
        'exam-periods' => [
            'label' => 'Exam Periods',
            'group' => 'Examinations',
            // update covers payment, scheduling and attendance; import: student file; export: print and Excel/PDF
            'actions' => ['view', 'create', 'update', 'delete', 'import', 'export'],
        ],
        'exam-setup' => [
            'label' => 'Exam Setup',
            'group' => 'Examinations',
            // Lecturers, subjects and rooms
            'actions' => ['view', 'create', 'update', 'delete', 'import', 'export'],
        ],
        'certificates' => [
            'label' => 'Certificates',
            'group' => 'Certificates',
            // view: list and open, create / update / delete: the typed certificate details (standalone from students),
            // export: print certificates (to be refined once printing is defined)
            'actions' => ['view', 'create', 'update', 'delete', 'export'],
        ],
        'letters' => [
            'label' => 'Outgoing Letters',
            'group' => 'Certificates',
            // view: list and student Letters tab, create: take a number, update: edit / change status / cancel /
            // set the starting number, import: the old sheet, export: monthly Excel. Letters are never deleted.
            // approve_reissue: approve or reject a reissue request (never your own).
            // reissue_one_time: reissue a lost or wrong one-time document straight from Take number, with a reason
            // (new number; the old letter becomes Replaced). Without it a second one-time document is refused.
            'actions' => ['view', 'create', 'update', 'import', 'export', 'approve_reissue', 'reissue_one_time'],
        ],
        // Requests students send online from /docs (Drop Out, Long Leave).
        // view: list requests and open attachments, update: approve / reject, export: Excel list
        'digital-docs' => [
            'label' => 'Student Requests',
            'group' => 'Digital Docs',
            'actions' => ['view', 'update', 'export'],
        ],
        // Student contracts staff make and print (Digital Docs > Contract). Only a super admin has it
        // until a role is given it. view: list and print, create: make one, delete: remove a wrong one,
        // export: Excel list
        'contracts' => [
            'label' => 'Contracts',
            'group' => 'Digital Docs',
            'actions' => ['view', 'create', 'delete', 'export'],
        ],
        'users' => [
            'label' => 'Users',
            'group' => 'Administration',
            'actions' => ['view', 'create', 'update', 'delete'],
        ],
        'roles' => [
            'label' => 'Roles & Permissions',
            'group' => 'Administration',
            'actions' => ['view', 'create', 'update', 'delete'],
        ],
        // Read-only: nobody can edit or delete audit log lines through the app.
        'audit-log' => [
            'label' => 'Audit Log',
            'group' => 'Administration',
            'actions' => ['view', 'export'],
        ],
        'ui-library' => [
            'label' => 'UI Library',
            'group' => 'System',
            'actions' => ['view'],
        ],
        'settings' => [
            'label' => 'Settings',
            'group' => 'System',
            'actions' => ['view'],
        ],
    ],

    'action_labels' => [
        'view' => 'View',
        'create' => 'Create',
        'update' => 'Edit',
        'delete' => 'Delete',
        'import' => 'Import',
        'export' => 'Export',
        'approve_reissue' => 'Approve reissue',
    ],

];
