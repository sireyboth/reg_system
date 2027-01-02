"use client";

import { useState } from "react";
import { ConfirmationDialog, useToast } from "@/components/ui";
import { attendanceApi, clashesOf, type AttendanceClass } from "./api";
import { classLine } from "./ui";

/** Brings a deleted class back. When the same class was made again, the server's warning is shown first. */
export function RestoreClassDialog({ item: c, onClose, onRestored }: { item: AttendanceClass; onClose: () => void; onRestored: () => void }) {
  const toast = useToast();
  const [warned, setWarned] = useState(false);

  return (
    <ConfirmationDialog
      open
      onClose={onClose}
      title="Restore this class?"
      description={
        <>
          <strong className="text-fg">{c.subject}</strong> · {classLine(c)}
          <br />
          It returns with its student list, attendance and scores, and they count on the report cards again.
        </>
      }
      confirmLabel={warned ? "Restore anyway" : "Restore"}
      pendingLabel="Restoring…"
      onConfirm={async () => {
        try {
          await attendanceApi.restoreClass(c.id, warned);
        } catch (e) {
          if (clashesOf(e).length) setWarned(true);
          throw e; // the dialog stays open and shows the message
        }
        toast.success("Class restored", { description: c.subject });
        onRestored();
      }}
    />
  );
}
