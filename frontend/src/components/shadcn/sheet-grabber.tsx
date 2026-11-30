"use client"

import * as React from "react"
import { cn } from "@/lib/utils"

/**
 * Phones (< 640px) show every dialog as a bottom sheet, like a native app: full width, docked to the
 * bottom, rounded top corners, slides up, and can be dragged down to close. From `sm` up it is a
 * centred dialog that fades and zooms. Shared by Dialog and AlertDialog content.
 */
export const responsiveDialogClasses = cn(
  // phone: bottom sheet
  "fixed inset-x-0 bottom-0 z-50 grid w-full max-h-[92dvh] gap-4 overflow-y-auto rounded-t-2xl border-t border-border bg-popover p-6",
  "pb-[calc(1.5rem+env(safe-area-inset-bottom))] text-popover-foreground shadow-lg outline-none",
  "duration-300 ease-[var(--ease-out)] data-[state=open]:animate-in data-[state=open]:slide-in-from-bottom",
  "data-[state=closed]:animate-out data-[state=closed]:slide-out-to-bottom data-[state=closed]:duration-200",
  // sm+: centred dialog
  "sm:inset-x-auto sm:bottom-auto sm:top-1/2 sm:left-1/2 sm:max-w-lg sm:-translate-x-1/2 sm:-translate-y-1/2",
  "sm:rounded-2xl sm:border sm:pb-6 sm:duration-200",
  "sm:data-[state=open]:slide-in-from-bottom-0 sm:data-[state=open]:fade-in-0 sm:data-[state=open]:zoom-in-95",
  "sm:data-[state=closed]:slide-out-to-bottom-0 sm:data-[state=closed]:fade-out-0 sm:data-[state=closed]:zoom-out-95"
)

const PHONE = "(max-width: 639.98px)"

/**
 * The grab bar at the top of a bottom sheet (phones only). Dragging it moves the sheet with the
 * finger; releasing past a quarter of its height, or flicking down, calls `onDismiss`. Without
 * `onDismiss` (e.g. while a request is pending) the bar is shown but does not drag.
 * The sheet element must carry `data-sheet`.
 */
function SheetGrabber({ onDismiss, className }: { onDismiss?: () => void; className?: string }) {
  const drag = React.useRef<{ y: number; t: number; el: HTMLElement } | null>(null)

  const end = (event: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current
    drag.current = null
    if (!d) return
    const dy = Math.max(0, event.clientY - d.y)
    const velocity = dy / Math.max(1, performance.now() - d.t)
    d.el.style.transition = "transform 220ms var(--ease-out)"
    if (onDismiss && (dy > d.el.offsetHeight * 0.25 || velocity > 0.6)) {
      // Finish the slide from where the finger left it, then close (the exit animation keeps it off-screen).
      d.el.style.transform = "translateY(100%)"
      window.setTimeout(onDismiss, 160)
    } else {
      d.el.style.transform = ""
    }
  }

  return (
    <div
      aria-hidden="true"
      data-slot="sheet-grabber"
      className={cn("-mt-3 mb-1 flex h-5 shrink-0 touch-none items-center justify-center sm:hidden", onDismiss && "cursor-grab", className)}
      onPointerDown={(event) => {
        if (!onDismiss || !window.matchMedia(PHONE).matches) return
        const el = event.currentTarget.closest<HTMLElement>("[data-sheet]")
        if (!el) return
        event.currentTarget.setPointerCapture(event.pointerId)
        drag.current = { y: event.clientY, t: performance.now(), el }
        el.style.transition = "none"
      }}
      onPointerMove={(event) => {
        const d = drag.current
        if (!d) return
        d.el.style.transform = `translateY(${Math.max(0, event.clientY - d.y)}px)`
      }}
      onPointerUp={end}
      onPointerCancel={end}
    >
      <span className="h-1.5 w-10 rounded-full bg-border-strong" />
    </div>
  )
}

export { SheetGrabber }
