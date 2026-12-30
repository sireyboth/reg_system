/**
 * Building blocks of the redesigned student pages under src/app/(student)/: /home, /my-calendar and
 * /attendance-report. Their colours are the "office" palette in globals.css (5d). The older public pages
 * (/id-photo, /docs, /exam-schedule, /attend, /card) keep "@/components/public".
 */
export { STUDENT_WIDTH, StudentBody, StudentHeader, StudentHeaderTools, StudentShell } from "./student-shell";
export { StudentSheet } from "./student-sheet";
export { Segments, STUDENT_BUTTON, STUDENT_BUTTON_OUTLINE, StudentError, StudentNote } from "./student-parts";
