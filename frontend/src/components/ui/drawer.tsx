"use client";

import type { ReactNode } from "react";
import { X } from "@/components/icons";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/shadcn/sheet";
import { cn } from "@/lib/cn";
import { IconButton } from "./icon-button";

export type DrawerProps = {
  open: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  dismissible?: boolean;
};

const widths = { sm: "sm:max-w-sm", md: "sm:max-w-md", lg: "sm:max-w-2xl" };

/** shadcn/ui Sheet: a side panel for detail views and secondary forms that keeps the page visible. */
export function Drawer({ open, onClose, title, description, children, footer, size = "md", dismissible = true }: DrawerProps) {
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => {
        if (!next && dismissible) onClose();
      }}
    >
      <SheetContent
        side="right"
        showCloseButton={false}
        onDragDismiss={dismissible ? onClose : undefined}
        onEscapeKeyDown={(e) => !dismissible && e.preventDefault()}
        onInteractOutside={(e) => !dismissible && e.preventDefault()}
        {...(description ? {} : { "aria-describedby": undefined })}
        className={cn("w-full gap-0 border-border", widths[size])}
      >
        <SheetHeader className="flex-row items-start gap-4 border-b border-border px-6 pb-4 pt-1 sm:py-5">
          <div className="min-w-0 flex-1">
            <SheetTitle className="text-lg font-bold">{title}</SheetTitle>
            {description && <SheetDescription className="mt-0.5 text-[13px]">{description}</SheetDescription>}
          </div>
          <IconButton icon={X} label="Close" size="sm" motion="rotate" onClick={onClose} disabled={!dismissible} className="-mr-2" />
        </SheetHeader>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer && (
          <SheetFooter className="mt-0 flex-col-reverse border-t border-border px-6 py-3.5 sm:flex-row sm:justify-end">{footer}</SheetFooter>
        )}
      </SheetContent>
    </Sheet>
  );
}
