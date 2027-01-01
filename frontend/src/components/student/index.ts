/**
 * Building blocks of the redesigned student pages under src/app/(student)/: /home, /my-calendar,
 * /attendance-report and /id-photo. Their colours are the "office" palette in globals.css (5d). The older public pages
 * (/docs, /exam-schedule, /attend, /card) keep "@/components/public".
 */
export { STUDENT_NAV_SPACE, STUDENT_WIDTH, StudentBody, StudentHeader, StudentHeaderTools, StudentShell } from "./student-shell";
export { useStudentNavHidden } from "./student-nav";
export { StudentFrameTransition, StudentPage } from "./student-page";
export { SignOutDialog } from "./sign-out-dialog";
export { StudentSheet } from "./student-sheet";
export { Segments, STUDENT_BUTTON, STUDENT_CARD, STUDENT_BUTTON_OUTLINE, StudentError, StudentNote } from "./student-parts";
