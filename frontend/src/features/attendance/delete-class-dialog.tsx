"use client";

import { useRef, useState } from "react";
import { ConfirmationDialog, useToast } from "@/components/ui";
import { attendanceApi, type AttendanceClass } from "./api";
import { classLine } from "./ui";

/** Office accounts that may delete a class; the server checks the same two permissions. */
export const canDeleteClass = (can: (permission: string) => boolean) => can("attendance.create") && can("attendance.delete");

/** Deletes a class after two warnings: which class it is, then what disappears with it. */
export function DeleteClassDialog({ item: c, onClose, onDeleted }: { item: AttendanceClass; onClose: () => void; onDeleted: () => void }) {
  const toast = useToast();
  const [step, setStep] = useState<1 | 2>(1);
  // The first dialog also calls onClose after "Continue"; only a cancel may close everything.
  const continued = useRef(false);

  const students = c.students_count ?? 0;
  const days = c.sessions_count ?? 0;
  const list = `${students} student${students === 1 ? "" : "s"} on the list`;

  return (
    <>
      <ConfirmationDialog
        open={step === 1}
        onClose={() => !continued.current && onClose()}
        tone="danger"
        title="Delete this class?"
        description={
          <>
            <strong className="text-fg">{c.subject}</strong> · {classLine(c)}
            <br />
            Lecturer: {c.lecturer?.name ?? "none"}
          </>
        }
        confirmLabel="Continue"
        onConfirm={() => {
          continued.current = true;
          setStep(2);
        }}
      />
      <ConfirmationDialog
        open={step === 2}
        onClose={onClose}
        tone="danger"
        focusCancel
        title="Last warning: are you sure?"
        description={
          days > 0 ? (
            <>
              This class has <strong className="text-fg">{days} day{days === 1 ? "" : "s"} of attendance</strong> and {list}. The lecturer can no longer open it, students can no longer scan, and its attendance and scores leave the report cards. The office can restore it from the Deleted tab.
            </>
          ) : (
            <>No attendance has been taken yet ({list}). The lecturer can no longer open this class. Students stay in the main list. The office can restore it from the Deleted tab.</>
          )
        }
        confirmLabel="Yes, delete class"
        cancelLabel="Keep class"
        pendingLabel="Deleting…"
        onConfirm={async () => {
          await attendanceApi.deleteClass(c.id);
          toast.success("Class deleted", { description: c.subject });
          onDeleted();
        }}
      />
    </>
  );
}
