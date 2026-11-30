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
    ],

];
