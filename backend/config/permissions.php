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
        'monthly-report' => [
            'label' => 'Monthly Report',
            'group' => 'Reports',
            // view: open the reports, create: save (or re-save) a month, update: change chart colours,
            // delete: remove a saved month, export: Excel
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
            'actions' => ['view', 'create', 'update', 'import', 'export', 'approve_reissue'],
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
