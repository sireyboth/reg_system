"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Building, CalendarDays, Clock, GraduationCap, QrCode, User, Users } from "@/components/icons";
import { Badge, Button, ButtonLink, useToast } from "@/components/ui";
import { subjectTone, toneStyle } from "@/features/exams/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { getErrorMessage } from "@/lib/api/errors";
import { attendanceApi, type AttendanceClass } from "./api";
import { ClassDayModal } from "./class-day-modal";
import { ExportButton } from "./export-button";
import { classLine, timeRange, weekdayText } from "./ui";

/**
 * One class as a card. The whole card opens the class; the button goes straight to the QR screen.
 * `showOpen`: the class meets today, so one tap opens its QR code. Otherwise the lecturer chooses the date first.
 */
export function ClassTile({ item: c, canOpen, showOpen }: { item: AttendanceClass; canOpen: boolean; showOpen: boolean }) {
  const router = useRouter();
  const toast = useToast();
  const session = c.today_session;
  const [choosing, setChoosing] = useState(false);
  const open = useAsyncAction(() => attendanceApi.openToday(c.id), {
    onSuccess: (s) => router.push(`/attendance/sessions/${s.id}`),
    onError: (e) => toast.error("Could not open today's session", { description: getErrorMessage(e) }),
  });

  return (
    <article className="idc-tile relative flex h-full flex-col p-5" style={toneStyle(subjectTone(c.subject))}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-start gap-2 text-base font-semibold leading-snug">
            <span aria-hidden="true" className="mt-1.5 size-2.5 shrink-0 rounded-full bg-(--tone)" />
            {/* after:inset-0 makes the whole card the link. */}
            <Link href={`/attendance/classes/${c.id}`} className="min-w-0 break-words outline-none after:absolute after:inset-0 after:rounded-[20px] focus-visible:after:shadow-(--focus-ring)">
              {c.subject}
            </Link>
          </h3>
          <p className="mt-1 text-[13px] text-fg-muted">{classLine(c)}</p>
        </div>
        {session && (
          <Badge tone={session.is_open ? "success" : "neutral"} dot>
            {session.is_open ? "Open now" : "Closed"}
          </Badge>
        )}
      </div>

      <dl className="mb-4 mt-4 grid gap-2 text-[13px]">
        <Fact icon={Clock} label="Time">
          <span className="font-semibold tabular-nums">{timeRange(c.start_time, c.end_time)}</span>
          <span className="text-fg-muted"> · {weekdayText(c.weekdays)}</span>
        </Fact>
        <Fact icon={Building} label="Place">
          {[c.campus?.label, c.room && `Room ${c.room}`].filter(Boolean).join(" · ") || "—"}
        </Fact>
        <Fact icon={User} label="Lecturer">
          {c.lecturer?.name ?? <span className="text-fg-muted">No lecturer</span>}
        </Fact>
      </dl>

      <div className="mt-auto flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-border pt-4 text-[13px] text-fg-muted">
        <Count icon={Users} value={c.students_count ?? 0} one="student" />
        <Count icon={CalendarDays} value={c.sessions_count ?? 0} one="meeting" />
      </div>

      {/* z-10: above the link that covers the whole card. */}
      <div className="relative z-10 mt-4 flex flex-wrap gap-2 [&>*]:flex-1">
        <ExportButton classId={c.id} size="sm">
          Excel
        </ExportButton>
        <ButtonLink size="sm" variant="outline" href={`/attendance/classes/${c.id}?tab=grades`} leftIcon={GraduationCap}>
          E-Grade
        </ButtonLink>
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
      </div>
      {choosing && <ClassDayModal item={c} onClose={() => setChoosing(false)} onDone={(s) => {
        setChoosing(false); // Next.js keeps this page alive: Back must not show the window again
        router.push(`/attendance/sessions/${s.id}`);
      }} />}
    </article>
  );
}

function Fact({ icon: Glyph, label, children }: { icon: typeof Clock; label: string; children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-2">
      <dt className="mt-0.5 text-fg-muted">
        <Glyph className="size-3.5" aria-hidden="true" />
        <span className="sr-only">{label}</span>
      </dt>
      <dd className="min-w-0 break-words">{children}</dd>
    </div>
  );
}

function Count({ icon: Glyph, value, one }: { icon: typeof Clock; value: number; one: string }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <Glyph className="size-3.5" aria-hidden="true" />
      <span className="tabular-nums">
        {value} {one}
        {value === 1 ? "" : "s"}
      </span>
    </span>
  );
}
