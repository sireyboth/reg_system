"use client";

import { useRouter } from "next/navigation";
import { useState, type CSSProperties } from "react";
import { CircleCheck, EyeOff, GraduationCap, QrCode } from "@/components/icons";
import { Button, ButtonLink, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { ApiError, getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { attendanceApi, type AttendanceClass } from "./api";
import { ClassDayModal } from "./class-day-modal";
import { ExportButton } from "./export-button";

// Each row button has its own tint, set through --c: the theme has no named colour scale.
const TINTED = "border-[color-mix(in_srgb,var(--c)_40%,transparent)]! bg-[color-mix(in_srgb,var(--c)_14%,var(--surface))]! text-[color-mix(in_srgb,var(--c)_72%,var(--fg))]!";
const tint = (color: string) => ({ "--c": color }) as CSSProperties;

/**
 * The buttons of one row in the class list. The QR button goes straight to the QR screen.
 * `onToggle`: given to the office, to disable the class or enable it again.
 * `showOpen`: the class meets today, so one tap opens its QR code. Otherwise the lecturer chooses the date first.
 */
export function ClassActions({ item: c, canOpen, showOpen, onToggle }: { item: AttendanceClass; canOpen: boolean; showOpen: boolean; onToggle?: () => void }) {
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
    <div className="flex flex-wrap items-center justify-end gap-2 md:min-w-64 [&_a]:rounded-lg [&_button]:rounded-lg" onClick={(e) => e.stopPropagation()}>
      {/* Phones keep only the QR button: Excel and E-Grade are also inside the class. */}
      <span className="contents max-md:hidden">
        <span className="contents [&_button]:border-[color-mix(in_srgb,var(--c)_40%,transparent)]! [&_button]:bg-[color-mix(in_srgb,var(--c)_14%,var(--surface))]! [&_button]:text-[color-mix(in_srgb,var(--c)_72%,var(--fg))]!" style={tint("#059669")}>
        <ExportButton classId={c.id} size="sm">
          {/* Icons only on laptops, so the row fits without scrolling sideways. */}
          <span className="max-2xl:sr-only">Excel</span>
        </ExportButton>
        </span>
        <ButtonLink size="sm" variant="outline" href={`/attendance/classes/${c.id}?tab=grades`} leftIcon={GraduationCap} title="E-Grade" className={TINTED} style={tint("#7c3aed")}>
          <span className="max-2xl:sr-only">E-Grade</span>
        </ButtonLink>
      </span>
      {canOpen && !c.disabled &&
        (session?.is_open ? (
          <ButtonLink size="sm" href={`/attendance/sessions/${session.id}`} leftIcon={QrCode}>
            Show QR
          </ButtonLink>
        ) : (
          <Button size="sm" variant={session ? "outline" : "primary"} leftIcon={QrCode} loading={open.pending} onClick={() => (showOpen ? void open.run() : setChoosing(true))}>
            {!showOpen ? "Take attendance" : session ? "Reopen" : "Open QR"}
          </Button>
        ))}
      {onToggle && (
        <Button
          size="sm"
          variant="outline"
          leftIcon={c.disabled ? CircleCheck : EyeOff}
          onClick={onToggle}
          className={cn("backdrop-blur-md", TINTED)}
          style={tint(c.disabled ? "#059669" : "#d97706")}
        >
          {c.disabled ? "Enable" : "Disable"}
        </Button>
      )}
      {choosing && <ClassDayModal item={c} onClose={() => setChoosing(false)} onDone={(s) => {
        setChoosing(false); // Next.js keeps this page alive: Back must not show the window again
        router.push(`/attendance/sessions/${s.id}`);
      }} />}
    </div>
  );
}
