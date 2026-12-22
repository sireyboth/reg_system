import type { ReactNode } from "react";
import type { CourseNotice, SaveResponse } from "./api";

type Toast = {
  info: (title: ReactNode, options?: { description?: ReactNode; duration?: number }) => unknown;
  warning: (title: ReactNode, options?: { description?: ReactNode; duration?: number }) => unknown;
};

/** "2 new courses added: ENGL102, CSOA101" */
export const createdSummary = (codes: string[]) => `${codes.length} new course${codes.length === 1 ? "" : "s"} added: ${codes.join(", ")}`;

/** "ENG102 already exists as 'English 2'. The pasted title 'English II' was not saved." */
export const noticeText = (n: CourseNotice) => `${n.code} already exists as '${n.saved_title}'. The pasted title '${n.pasted_title}' was not saved.`;

/**
 * After a save: a short summary of the courses that were added, and ONE warning that lists every title that was not
 * saved. The warning has no timeout (duration 0): it stays until the user closes it.
 */
export function announceCourses(toast: Toast, courses: SaveResponse["courses"]) {
  if (courses.created.length > 0) toast.info(createdSummary(courses.created));
  if (courses.notices.length > 0) {
    toast.warning(courses.notices.length === 1 ? "A course title was not saved" : `${courses.notices.length} course titles were not saved`, {
      duration: 0,
      description: (
        <ul className="list-disc space-y-1 pl-4">
          {courses.notices.map((n) => (
            <li key={`${n.code}|${n.pasted_title}`}>{noticeText(n)}</li>
          ))}
        </ul>
      ),
    });
  }
}
