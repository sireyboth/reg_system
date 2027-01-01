"use client";

import { useState, type FormEvent } from "react";
import { Download, Pencil, RefreshCw, Trash, X } from "@/components/icons";
import { useTabBarHidden } from "@/components/layout/tab-bar";
import { Button, ConfirmationDialog, IconButton, Input, Modal, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { downloadFile, studentsApi, type BulkResult, type Lookups } from "./api";
import { ChoiceSelect, codeOptions, Textarea } from "./shared";

type BulkActionBarProps = {
  ids: number[];
  /** The list shows deleted students: offer Restore instead of Change status / Delete. */
  deletedView: boolean;
  can: (permission: string) => boolean;
  lookups: Lookups | undefined;
  onClear: () => void;
  /** After a change: reload the list and clear the ticks. */
  onDone: () => void;
};

/**
 * Floating bar shown while rows of the student list are ticked: change status, export,
 * delete or restore them in one go. Each action reports what was done and what was skipped.
 */
export function BulkActionBar({ ids, deletedView, can, lookups, onClear, onDone }: BulkActionBarProps) {
  useTabBarHidden();
  const toast = useToast();
  const [dialog, setDialog] = useState<"status" | "delete" | "restore" | null>(null);
  const count = ids.length;
  const noun = `${count} student${count === 1 ? "" : "s"}`;

  /** One toast that says what happened, including rows that could not be changed. */
  const report = (verb: string, result: BulkResult) => {
    const left = result.skipped.length + result.not_found;
    const parts = [
      result.unchanged > 0 && `${result.unchanged} already had it`,
      result.skipped.length > 0 && `${result.skipped.length} skipped`,
      result.not_found > 0 && `${result.not_found} no longer available`,
    ].filter(Boolean);
    const title = `${verb} ${result.done} of ${result.requested} student${result.requested === 1 ? "" : "s"}`;
    // The first refusal says why; the rest are usually the same reason.
    const first = result.skipped[0];
    const description = [parts.join(" · "), first && `${first.student_code}: ${first.message}`].filter(Boolean).join(" — ");
    (left > 0 ? toast.warning : toast.success)(title, description ? { description } : undefined);
    onDone();
  };

  const exporting = useAsyncAction(
    () => downloadFile("/students/export", { ids: ids.join(","), trashed: deletedView ? "1" : undefined }, "students.xlsx"),
    { onError: (err) => toast.error("Export failed", { description: getErrorMessage(err) }) },
  );

  return (
    <>
      <div
        role="region"
        aria-label="Bulk actions"
        className={cn(
          "fixed inset-x-3 bottom-[max(1rem,env(safe-area-inset-bottom))] z-40 mx-auto flex w-auto max-w-fit items-center gap-1 rounded-2xl border border-border",
          "bg-surface/95 p-1.5 pl-2 shadow-lg ring-1 ring-black/5 backdrop-blur supports-backdrop-filter:bg-surface/80",
          "animate-in fade-in-0 slide-in-from-bottom-4 duration-200",
        )}
      >
        <IconButton icon={X} label="Clear selection" size="sm" onClick={onClear} />
        <p className="mr-2 whitespace-nowrap pl-0.5 text-sm font-semibold tabular-nums" aria-live="polite">
          <span className="mr-1.5 inline-flex min-w-6 justify-center rounded-full bg-primary px-1.5 py-0.5 text-xs text-primary-fg">{count}</span>
          <span className="max-sm:sr-only">selected</span>
        </p>
        <span aria-hidden="true" className="mx-1 h-6 w-px bg-border" />

        {!deletedView && can("students.update") && (
          <Button size="sm" variant="ghost" leftIcon={Pencil} onClick={() => setDialog("status")}>
            <span className="max-sm:sr-only">Change status</span>
          </Button>
        )}
        {can("students.export") && (
          <Button size="sm" variant="ghost" leftIcon={Download} loading={exporting.pending} loadingText="Exporting…" onClick={() => void exporting.run()}>
            <span className="max-sm:sr-only">Export</span>
          </Button>
        )}
        {deletedView
          ? can("students.delete") && (
              <Button size="sm" variant="ghost" leftIcon={RefreshCw} onClick={() => setDialog("restore")}>
                <span className="max-sm:sr-only">Restore</span>
              </Button>
            )
          : can("students.delete") && (
              <Button size="sm" variant="ghost" leftIcon={Trash} className="text-danger hover:bg-danger-soft hover:text-danger" onClick={() => setDialog("delete")}>
                <span className="max-sm:sr-only">Delete</span>
              </Button>
            )}
      </div>

      {dialog === "status" && (
        <StatusDialog
          ids={ids}
          lookups={lookups}
          onClose={() => setDialog(null)}
          onSaved={(result) => {
            setDialog(null);
            report("Updated", result);
          }}
        />
      )}

      <ConfirmationDialog
        open={dialog === "delete"}
        onClose={() => setDialog(null)}
        tone="danger"
        title={`Delete ${noun}?`}
        description="They move to Deleted (switch on “Deleted” to see them) and can be restored later. History is kept."
        confirmLabel={`Delete ${noun}`}
        pendingLabel="Deleting…"
        onConfirm={async () => report("Deleted", await studentsApi.bulkDelete(ids))}
      />

      <ConfirmationDialog
        open={dialog === "restore"}
        onClose={() => setDialog(null)}
        title={`Restore ${noun}?`}
        description="A student whose ID, major and batch have been registered again since is skipped."
        confirmLabel={`Restore ${noun}`}
        pendingLabel="Restoring…"
        onConfirm={async () => report("Restored", await studentsApi.bulkRestore(ids))}
      />
    </>
  );
}

function StatusDialog({
  ids,
  lookups,
  onClose,
  onSaved,
}: {
  ids: number[];
  lookups: Lookups | undefined;
  onClose: () => void;
  onSaved: (result: BulkResult) => void;
}) {
  const [status, setStatus] = useState("");
  const [reason, setReason] = useState("");
  const [date, setDate] = useState(() => new Date().toISOString().slice(0, 10));

  const save = useAsyncAction(
    () => studentsApi.bulkStatus(ids, { status, reason: reason.trim() || undefined, effective_date: date || undefined }),
    { onSuccess: onSaved },
  );

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (status) void save.run();
  };

  return (
    <Modal
      open
      title="Change status"
      description={`Sets the status of ${ids.length} student${ids.length === 1 ? "" : "s"}. Each change is kept in their status history.`}
      onClose={onClose}
      dismissible={!save.pending}
      footer={
        <>
          <Button variant="outline" onClick={onClose} disabled={save.pending}>
            Cancel
          </Button>
          <Button type="submit" form="bulk-status-form" loading={save.pending} loadingText="Saving…" disabled={!status}>
            Apply to {ids.length}
          </Button>
        </>
      }
    >
      <form id="bulk-status-form" onSubmit={submit} className="flex flex-col gap-4">
        <ChoiceSelect label="New status" required value={status} onChange={setStatus} options={codeOptions(lookups, "student_status")} placeholder="Choose a status" />
        <Input id="bulk-status-date" type="date" label="Effective date" value={date} onChange={(e) => setDate(e.target.value)} />
        <Textarea id="bulk-status-reason" label="Reason" hint="Optional. Saved in each student's status history." maxLength={255} value={reason} onChange={(e) => setReason(e.target.value)} />
        {save.error != null && <p className="rounded-lg bg-danger-soft px-3 py-2 text-sm text-danger-soft-fg">{getErrorMessage(save.error)}</p>}
      </form>
    </Modal>
  );
}
