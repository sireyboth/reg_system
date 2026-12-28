"use client";

import type { ReactNode } from "react";
import { Icon, Info, TriangleExclamationPoint } from "@/components/icons";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/shadcn/alert-dialog";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { Button } from "./button";

export type ConfirmationDialogProps = {
  open: boolean;
  onClose: () => void;
  /** May be async. The dialog shows a loading state, blocks dismissal and closes on success. */
  onConfirm: () => void | Promise<void>;
  title: ReactNode;
  description?: ReactNode;
  confirmLabel?: string;
  pendingLabel?: string;
  cancelLabel?: string;
  tone?: "default" | "danger";
  /** Start on Cancel, so pressing Enter twice cannot confirm a serious action. */
  focusCancel?: boolean;
};

/** shadcn/ui AlertDialog (role="alertdialog"; outside clicks never dismiss it) with async confirm. */
export function ConfirmationDialog({
  open,
  onClose,
  onConfirm,
  title,
  description,
  confirmLabel = "Confirm",
  pendingLabel,
  cancelLabel = "Cancel",
  tone = "default",
  focusCancel = false,
}: ConfirmationDialogProps) {
  const { run, pending, error, reset } = useAsyncAction(async () => {
    await onConfirm();
    onClose();
  });

  const close = () => {
    if (pending) return;
    reset();
    onClose();
  };

  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && close()}>
      <AlertDialogContent
        onEscapeKeyDown={(e) => pending && e.preventDefault()}
        onDragDismiss={pending ? undefined : close}
        {...(description ? {} : { "aria-describedby": undefined })}
        className="sm:max-w-[420px]"
      >
        <div className="flex gap-3.5">
          <span
            className={cn(
              "inline-flex size-10 shrink-0 items-center justify-center rounded-full",
              tone === "danger" ? "bg-danger-soft text-danger-soft-fg" : "bg-surface-active text-fg",
            )}
          >
            <Icon icon={tone === "danger" ? TriangleExclamationPoint : Info} size={19} />
          </span>
          <AlertDialogHeader className="min-w-0 place-items-start gap-1.5 text-left">
            <AlertDialogTitle className="text-[17px] font-bold leading-snug">{title}</AlertDialogTitle>
            {description && <AlertDialogDescription className="text-[13.5px] leading-relaxed">{description}</AlertDialogDescription>}
          </AlertDialogHeader>
        </div>

        {error ? (
          <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">
            {getErrorMessage(error)}
          </p>
        ) : null}

        <AlertDialogFooter>
          <Button variant="outline" onClick={close} disabled={pending} autoFocus={focusCancel}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === "danger" ? "danger" : "primary"}
            onClick={() => run()}
            loading={pending}
            loadingText={pendingLabel}
            autoFocus={!focusCancel}
          >
            {confirmLabel}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
