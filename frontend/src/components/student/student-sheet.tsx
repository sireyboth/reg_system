"use client";

import { useEffect, useId, useRef, type ReactNode } from "react";

/**
 * Panel that slides up from the bottom of the phone; a window in the middle of a computer screen. A native <dialog>: the browser keeps the focus inside
 * and closes it with Esc or the phone's back gesture. Render it only while it is open.
 */
export function StudentSheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    dialog?.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onCancel={(e) => {
        e.preventDefault(); // the parent closes it, by not rendering it any more
        onClose();
      }}
      // A tap on the dialog itself, not on its content, is a tap outside the panel.
      onClick={(e) => e.target === e.currentTarget && onClose()}
      className="student-sheet mx-auto mt-auto mb-0 max-h-[88dvh] w-full max-w-[480px] overflow-y-auto rounded-t-[26px] bg-bg p-0 text-fg lg:my-auto lg:rounded-[26px] backdrop:bg-black/55"
    >
      <div className="px-5 pt-6 pb-[max(1.5rem,env(safe-area-inset-bottom))]">
        <h2 id={titleId} className="mb-2 text-[21px] leading-[1.6] font-bold">
          {title}
        </h2>
        {children}
      </div>
    </dialog>
  );
}
