import { ViewTransition, type ReactNode } from "react";

/*
 * How a student page comes in and goes out. The bottom bar and the back arrow say which way ("nav-forward",
 * "nav-back"); any other way, such as the phone's back button, is the plain fade of the other pages.
 */
const ENTER = { "nav-forward": "student-forward", "nav-back": "student-back", default: "page-enter" };
const EXIT = { "nav-forward": "student-forward", "nav-back": "student-back", default: "page-exit" };

/** Wrap each page.tsx of (student)/ in this. In the page, not the layout: a layout stays, so it never enters or leaves. */
export function StudentPage({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={ENTER} exit={EXIT} default="none">
      <div className="flex flex-1 flex-col">{children}</div>
    </ViewTransition>
  );
}

/** Outermost in (student)/layout.tsx (React ignores it inside another element): for going to and coming from a page outside (student)/. */
export function StudentFrameTransition({ children }: { children: ReactNode }) {
  return (
    <ViewTransition enter={ENTER} exit={EXIT} default="none">
      {children}
    </ViewTransition>
  );
}
