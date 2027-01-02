<?php

/*
| REG-AWP: the Registrar's Office annual work plan. Units, statuses and counting follow the registrar's sheet
| "REGISTRAR AWP 2027 - Work Plan".
*/

return [

    // Numbered as in the sheet: every WBS number of a unit starts with its number. Listed A-Z, which is the
    // order they are shown and exported in (registrar, 2026-12-28).
    'units' => [
        5 => 'Certificate and ID Card',
        1 => 'Enrollment and Statistics',
        4 => 'Exam Affairs',
        3 => 'Grading',
        6 => 'Registrar Office Management',
    ],

    // Tabs of the sheet that are part of another unit here: Transfer belongs to Enrollment (registrar, 2026-12-28).
    // There is no unit 2; the others keep the sheet's numbers.
    'merged_tabs' => [2 => 1],

    // status => [label, share of an activity counted as complete]
    'statuses' => [
        'not_started' => ['label' => 'Not yet start', 'weight' => 0],
        'in_progress' => ['label' => 'In progress', 'weight' => 0.5],
        'done' => ['label' => 'Done', 'weight' => 1],
        'on_hold' => ['label' => 'On hold', 'weight' => 0],
    ],

    'priorities' => ['High', 'Medium', 'Low'],

    // Only rows this deep (1.2.3) are counted; 1 and 1.2 are headings.
    'counted_depth' => 3,

    // The person in charge is warned in dark red from this many days before the due date.
    'action_days_ahead' => 7,

    // The daily Telegram alert lists what is due within this many days, and at most this many per list.
    'remind_days_ahead' => 3,
    'remind_list_limit' => 5,

    // The sign-in pop-up lists only what is within this many days, ahead or overdue.
    'popup_days' => 30,

    // The order `awp:arrange` gives these activities inside a main activity, related ones together
    // (registrar, 2026-12-28). The sheet lists the E-grade lines and checklists at the bottom of each semester.
    'arrange' => [
        'Checklist: class lists, attendance sheets and timetable confirmed before classes start',
        'Weekday classes (WD)',
        'Weekday make-up classes',
        'Weekend classes (WK)',
        'Weekend make-up classes',
        'E-grade sent to lecturers',
        'E-grade submitted by lecturers',
        'Checklist: all lecturer score sheets received for every course and missing ones followed up',
        'Result announcement',
        'Result appeal',
        'Checklist: results checked against URM and signed off by head of office',
        'S1 admission',
        'S1 exam',
        'S1 result',
        'S1 appeal',
        'S2 admission',
        'S2 exam',
        'S2 result',
        'S2 appeal',
    ],

    // The role given to a user when an Administrator puts them in a unit.
    'member_role' => 'REG-AWP Member',
];
