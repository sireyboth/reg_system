import type { ReactNode } from "react";

/**
 * Action bar fixed to the bottom of the screen, like a phone app's action bar: the main buttons stay
 * under the thumb while the student scrolls. Respects the iPhone home-indicator area. While it is on
 * the page, globals.css (.public-footer) adds room under the footer so nothing hides behind it.
 */
export function PublicBottomBar({ children }: { children: ReactNode }) {
  return (
    <div className="public-bottombar fixed inset-x-0 bottom-0 z-30 print:hidden">
      <div className="mx-auto flex w-full max-w-lg items-center gap-3 px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
        {children}
      </div>
    </div>
  );
}
