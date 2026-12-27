"use client";

import type { ReactNode } from "react";
import { X } from "@/components/icons";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/shadcn/dialog";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";

export type ModalProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  /** Usually action buttons; rendered right-aligned in a footer bar. */
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  /** Set false while a request is pending so the dialog cannot be dismissed mid-operation. */
  dismissible?: boolean;
  hideCloseButton?: boolean;
  /**
   * Colour palette for the dialog. The dialog renders in a portal outside the page, so it
   * doesn't pick up a wrapper's data-accent: public pages pass "wu" to keep their palette.
   */
  accent?: "wu";
  /** Extra classes for the dialog box itself, such as a background of its own. */
  className?: string;
};

const widths = { sm: "sm:max-w-sm", md: "sm:max-w-lg", lg: "sm:max-w-2xl", xl: "sm:max-w-4xl" };

/**
 * shadcn/ui (Radix) Dialog: focus trap and restore, scroll lock, Escape and outside-click dismissal.
 * On phones it docks to the bottom of the screen as a sheet.
 */
export function Modal({
  open,
  onClose,
  title,
  description,
  children,
  footer,
  size = "md",
  dismissible = true,
  hideCloseButton = false,
  accent,
  className,
}: ModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next && dismissible) onClose();
      }}
    >
      <DialogContent
        data-accent={accent}
        showCloseButton={false}
        onDragDismiss={dismissible ? onClose : undefined}
        onEscapeKeyDown={(e) => !dismissible && e.preventDefault()}
        onInteractOutside={(e) => !dismissible && e.preventDefault()}
        // Without a description Radix warns; opt out explicitly when there is none.
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn(
          // Phones: bottom sheet with a grab bar (see shadcn/sheet-grabber); from sm: centred dialog.
          "flex flex-col gap-0 overflow-hidden p-0 pb-[env(safe-area-inset-bottom)] sm:max-h-[90dvh] sm:pb-0",
          "[&>[data-slot=sheet-grabber]]:mb-0 [&>[data-slot=sheet-grabber]]:mt-2",
          widths[size],
          className,
        )}
      >
        <DialogHeader className="flex-row items-start gap-4 px-6 pb-2 pt-2 text-left sm:pt-[22px]">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-lg font-bold leading-snug">{title}</DialogTitle>
            {description && <DialogDescription className="mt-1 text-[13.5px]">{description}</DialogDescription>}
          </div>
          {!hideCloseButton && (
            <IconButton icon={X} label="Close" size="sm" motion="rotate" onClick={onClose} disabled={!dismissible} className="-mr-2" />
          )}
        </DialogHeader>
        {children && <div className="min-h-0 flex-1 overflow-y-auto px-6 py-4">{children}</div>}
        {footer && <DialogFooter className="border-t border-border px-6 py-3.5">{footer}</DialogFooter>}
      </DialogContent>
    </Dialog>
  );
}
