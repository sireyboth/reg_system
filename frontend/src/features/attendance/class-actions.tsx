"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { GraduationCap, QrCode, Trash } from "@/components/icons";
import { Button, ButtonLink, IconButton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type AttendanceClass } from "./api";
import { ClassDayModal } from "./class-day-modal";
import { ExportButton } from "./export-button";

/**
 * The buttons of one row in the class list. The QR button goes straight to the QR screen.
 * `onDelete`: given when this row may be deleted (a class added by mistake).
 * `showOpen`: the class meets today, so one tap opens its QR code. Otherwise the lecturer chooses the date first.
 */
export function ClassActions({ item: c, canOpen, showOpen, onDelete }: { item: AttendanceClass; canOpen: boolean; showOpen: boolean; onDelete?: () => void }) {
  const router = useRouter();
  const toast = useToast();
  const session = c.today_session;
  const [choosing, setChoosing] = useState(false);
  const open = useAsyncAction(() => attendanceApi.openToday(c.id), {
    onSuccess: (s) => router.push(`/attendance/sessions/${s.id}`),
    // Another date or time than the schedule: ask what changed and why.
    onError: (e) => {
      if (e instanceof ApiError && (e.fieldError("kind") || e.fieldError("kind_note"))) setChoosing(true);
      else toast.error("Could not open today's session", { description: getErrorMessage(e) });
    },
  });

  return (
    // The row opens the class, so clicks here (and in the date window, which bubbles through React) stop at this box.
    <div className="flex items-center justify-end gap-2" onClick={(e) => e.stopPropagation()}>
      {/* Phones keep only the QR button: Excel and E-Grade are also inside the class. */}
      <span className="contents max-md:hidden">
        <ExportButton classId={c.id} size="sm">
          Excel
        </ExportButton>
        <ButtonLink size="sm" variant="outline" href={`/attendance/classes/${c.id}?tab=grades`} leftIcon={GraduationCap}>
          E-Grade
        </ButtonLink>
      </span>
      {canOpen &&
        (session?.is_open ? (
          <ButtonLink size="sm" href={`/attendance/sessions/${session.id}`} leftIcon={QrCode}>
            Show QR
          </ButtonLink>
        ) : (
          <Button size="sm" variant={session ? "outline" : "primary"} leftIcon={QrCode} loading={open.pending} onClick={() => (showOpen ? void open.run() : setChoosing(true))}>
            {!showOpen ? "Take attendance" : session ? "Reopen" : "Open QR"}
          </Button>
        ))}
      {onDelete && <IconButton icon={Trash} label={`Delete ${c.subject}`} variant="danger" size="sm" tooltip onClick={onDelete} />}
      {choosing && <ClassDayModal item={c} onClose={() => setChoosing(false)} onDone={(s) => {
        setChoosing(false); // Next.js keeps this page alive: Back must not show the window again
        router.push(`/attendance/sessions/${s.id}`);
      }} />}
    </div>
  );
}
