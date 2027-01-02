"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, Clock, Lock, LockOpen, Maximize2, Pencil, QrCode, Smartphone, Users } from "@/components/icons";
import { useTabBarHidden } from "@/components/layout/tab-bar";
import { Badge, Button, ButtonLink, Card, ConfirmationDialog, ErrorState, Modal, PageSkeleton, SearchInput, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Callout, StatCard } from "@/features/exams/ui";
import { attendanceApi, type AttendanceStatus, type SessionDetail, type SessionStudent } from "./api";
import { ClassDayModal } from "./class-day-modal";
import { AttendancePage } from "./shell";
import { StyledQr } from "./styled-qr";
import { LockedNotice } from "./locked-notice";
import { BlockedScan, DayKindBadge, MarkKey, NoMatch, StatusPicker, UnpaidBadge, classLine, dayText, localTime, localToday, matches, rowTint } from "./ui";

/** How often the open session's list is refreshed, so scans appear while the QR is on screen. */
const LIVE_EVERY_MS = 4000;
/** The QR changes every 30 s on the server; asking every 5 s keeps the screen at most 5 s behind. */
const QR_EVERY_MS = 5000;

export function AttendanceSessionView({ id }: { id: number }) {
  const toast = useToast();
  const { can } = useAuth();
  const mayMark = can("attendance.update");
  const request = useRequest((signal) => attendanceApi.session(id, signal), ["attendance-session", id]);
  const { refetch } = request;
  // The answer of the last change (mark, close, reopen). It is shown until the next poll lands; each
  // change also restarts the poll, which aborts one already in flight, so an answer from before the
  // change can never put an old mark back on screen.
  const [fresh, setFresh] = useState<SessionDetail | null>(null);
  const [polled, setPolled] = useState(request.data);
  if (polled !== request.data) {
    setPolled(request.data);
    setFresh(null);
  }
  const data = fresh && fresh.id === id ? fresh : request.data;
  const changed = (next: SessionDetail) => {
    setFresh(next);
    refetch();
  };
  const [closing, setClosing] = useState(false);
  const [changingDay, setChangingDay] = useState(false);
  // On a phone the list opens as a sheet over the QR code, from a button that is always in reach.
  const [listOpen, setListOpen] = useState(false);

  // Live list while the session is open, so scans appear while the QR is on screen.
  const isOpen = data?.is_open ?? false;
  useTabBarHidden(isOpen && mayMark && !data?.locked); // the "See list" button is at the bottom then
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => document.visibilityState === "visible" && refetch(), LIVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [isOpen, refetch]);

  const reopen = useAsyncAction(() => attendanceApi.openToday(data!.class.id), {
    onSuccess: changed,
    onError: (e) => toast.error("Could not reopen", { description: getErrorMessage(e) }),
  });

  if (request.error && !data) return <AttendancePage><ErrorState error={request.error} onRetry={request.refetch} /></AttendancePage>;
  if (!data) return <PageSkeleton />;

  const canUpdate = mayMark && !data.locked;
  const t = data.totals;
  const today = localToday();
  const split = data.periods > 1;
  // What closing does: U for the students without a mark in each session that was held.
  const missing = data.started.map((p) => ({ period: p, count: data.students.filter((s) => !s.see_office && s.marks[p - 1] === null).length }));
  const notHeld = Array.from({ length: data.periods }, (_, i) => i + 1).filter((p) => !data.started.includes(p));
  const canHideList = data.is_open && canUpdate;
  const blockedCount = data.students.filter(isBlocked).length;

  return (
    <AttendancePage>
      <ButtonLink href={`/attendance/classes/${data.class.id}`} variant="outline" size="sm" leftIcon={ChevronLeft} className="mb-3">
        Back to class
      </ButtonLink>

      {/* On a phone with the QR code showing, only the essentials: the whole code must fit above the list button. */}
      <div className={cn("flex gap-3 sm:mb-5 sm:flex-row sm:items-end sm:justify-between", canHideList ? "mb-3 items-center justify-between" : "mb-5 flex-col")}>
        <div className="min-w-0">
          <div className={cn("mb-2 flex-wrap items-center gap-2", canHideList ? "hidden sm:flex" : "flex")}>
            {data.is_open ? <Badge tone="success" dot>Open</Badge> : <Badge tone="neutral">Closed</Badge>}
            {split && data.is_open && <Badge tone="info">Session {data.period} of {data.periods}</Badge>}
            <Badge tone="primary">{classLine(data.class)}</Badge>
            <DayKindBadge kind={data.kind} />
          </div>
          <h1 className={cn("font-semibold leading-tight tracking-tight sm:text-[26px]", canHideList ? "text-xl" : "text-[26px]")}>{data.class.subject}</h1>
          {canHideList && <p className="text-xs text-fg-muted sm:hidden">{classLine(data.class)}</p>}
          <p className={cn("mt-1 flex-wrap items-center gap-x-3 text-sm text-fg-muted", canHideList ? "hidden sm:flex" : "flex")}>
            <span>{dayText(data.date)}</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              {localTime(data.starts_at)} – {localTime(data.ends_at)}
            </span>
            {data.class.room && <span>Room {data.class.room}</span>}
            {canUpdate && !data.is_open && (
              <Button size="sm" variant="ghost" leftIcon={Pencil} onClick={() => setChangingDay(true)}>
                Change date
              </Button>
            )}
          </p>
        </div>
        {mayMark && !data.is_open && data.date === today && (
          <Button leftIcon={QrCode} loading={reopen.pending} onClick={() => reopen.run()}>
            Reopen and show QR
          </Button>
        )}
      </div>

      {mayMark && data.locked && <LockedNotice />}
      {data.manual_reason && (
        <Callout tone="info" title="Marked by hand, allowed by the Registrar's Office" className="mb-5">
          {data.manual_reason}
        </Callout>
      )}

      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="space-y-4">
          {data.is_open && canUpdate ? (
            <>
              <QrPanel data={data} onChanged={changed} />
              {/* Under the QR code and as wide as it, so it is never hunted for. */}
              <Button variant="danger" size="lg" fullWidth leftIcon={Lock} className="h-14 text-base font-bold" onClick={() => setClosing(true)}>
                {split ? `Close class (Session ${data.period} of ${data.periods})` : "Close class"}
              </Button>
            </>
          ) : (
            <Callout tone="info" icon={Lock} title={data.is_open ? "Session is open" : "Session closed"}>
              {data.is_open
                ? "Only staff who can mark attendance see the QR code."
                : "The QR code no longer works. You can still change any mark below, today or later."}
            </Callout>
          )}
          {canUpdate && !data.is_open && <MarkRest data={data} onChanged={changed} />}
          <div className="grid grid-cols-2 gap-3">
            <StatCard icon={Users} tone="green" label="Present" value={t.present} of={t.students} />
            <StatCard icon={Clock} tone="blue" label="Late" value={t.late} of={t.students} />
            <StatCard icon={Users} tone="orange" label="Excused" value={t.excused} />
            <StatCard icon={Users} tone="rose" label={data.is_open ? "Not scanned yet" : "Unexcused"} value={data.is_open ? t.not_scanned : t.unexcused} />
          </div>
        </div>

        <div className="min-w-0">
          <div className={cn(canHideList && "hidden lg:block")}>
            <Card flush title="Students" description={data.is_open ? "Scans appear here as they arrive. Pick a letter to change a mark." : "Pick a letter to change a mark, for example U to E after a sick letter."}>
              <StudentList data={data} canUpdate={canUpdate} onChanged={changed} />
              <div className="border-t border-border px-4 py-3">
                <MarkKey />
              </div>
            </Card>
          </div>
        </div>
      </div>

      {canHideList && (
        <>
          <div className="h-20 lg:hidden" />
          <Button size="lg" leftIcon={Users} className="fixed inset-x-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 shadow-lg lg:hidden" onClick={() => setListOpen(true)}>
            {`${t.students - t.not_scanned} of ${t.students} marked${blockedCount ? ` · ${blockedCount} blocked` : ""} · See list`}
          </Button>
          <Modal open={listOpen} onClose={() => setListOpen(false)} title="Students" description={`${t.present} present, ${t.late} late, ${t.not_scanned} not scanned yet`}>
            <div className="-mx-4">
              <StudentList data={data} canUpdate={canUpdate} onChanged={changed} />
            </div>
          </Modal>
        </>
      )}

      {changingDay && (
        <ClassDayModal
          item={data.class}
          editing={data}
          onClose={() => setChangingDay(false)}
          onDone={(next) => {
            setChangingDay(false);
            changed(next);
            toast.success("Class date saved");
          }}
        />
      )}

      <ConfirmationDialog
        open={closing}
        onClose={() => setClosing(false)}
        title="Close this session?"
        description={[
          "The QR code stops working.",
          ...missing.map(({ period, count }) => `${split ? `Session ${period}: ` : ""}${count} student${count === 1 ? "" : "s"} without a mark will be marked U (unexcused).`),
          ...notHeld.map((p) => `Session ${p} was not held: its marks stay empty.`),
          "You can still change marks afterwards.",
        ].join(" ")}
        confirmLabel="Close session"
        onConfirm={async () => {
          changed(await attendanceApi.close(id));
          toast.success("Session closed");
        }}
      />
    </AttendancePage>
  );
}

/** Refused in the running session and not yet enabled. */
const isBlocked = (s: SessionStudent) => !!s.block && !s.can_rescan;

/** The rotating QR, large enough to scan from the back of the room; full screen for a projector. */
function QrPanel({ data, onChanged }: { data: SessionDetail; onChanged: (d: SessionDetail) => void }) {
  const { id: sessionId, period, periods } = data;
  const choose = useAsyncAction((next: number) => attendanceApi.choosePeriod(sessionId, next), {
    onSuccess: onChanged,
  });
  const panel = useRef<HTMLDivElement>(null);
  const [qr, setQr] = useState<Awaited<ReturnType<typeof attendanceApi.qr>> | null>(null);
  const url = qr?.url;
  const expires = qr ? new Date(qr.expires_at).getTime() : 0;
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const load = () =>
      attendanceApi
        .qr(sessionId, controller.signal)
        .then((next) => {
          if (!alive) return;
          setProblem(null);
          setQr(next);
        })
        .catch((e) => alive && !controller.signal.aborted && setProblem(getErrorMessage(e)));
    load();
    const timer = setInterval(load, QR_EVERY_MS);
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => {
      alive = false;
      controller.abort();
      clearInterval(timer);
      clearInterval(tick);
    };
  }, [sessionId, period]); // a changed session asks at once for its own "Present until" time

  const late = !!qr?.late_at && now > new Date(qr.late_at).getTime();
  const left = Math.max(0, Math.ceil((expires - now) / 1000));

  return (
    <div ref={panel} className="group flex flex-col items-center rounded-2xl border border-border bg-white p-3 text-center sm:p-5 text-[#171717] [&:fullscreen]:justify-center">
      {/* The page already shows the subject; a projector in full screen does not. */}
      <p className="mb-3 hidden text-sm font-semibold group-[:fullscreen]:block">{data.class.subject}</p>
      {periods > 1 && (
        <div role="group" aria-label="Session to take attendance for" className="flex w-full max-w-xs gap-1 rounded-2xl bg-[#f1f1f4] p-1">
          {Array.from({ length: periods }, (_, i) => i + 1).map((p) => (
            <button
              key={p}
              type="button"
              aria-pressed={p === period}
              disabled={choose.pending}
              onClick={() => p !== period && void choose.run(p)}
              className={cn(
                "min-h-11 flex-1 rounded-xl px-2 text-sm font-semibold transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1e3a8a] disabled:opacity-60",
                p === period ? "bg-[#14224f] text-white shadow-sm" : "text-[#525252] hover:bg-white",
              )}
            >
              Session {p}
            </button>
          ))}
        </div>
      )}
      {/* In the panel, because a toast is not visible in full screen. */}
      {!!choose.error && <p role="alert" className="mt-2 text-sm font-medium text-[#dc2626]">{getErrorMessage(choose.error)}</p>}
      {qr?.period === period && (
        <p className={cn("my-2 rounded-full px-3 py-1 text-sm font-semibold", late ? "bg-[#dbeafe] text-[#1e3a8a]" : "bg-[#d1fae5] text-[#064e3b]")}>
          {late ? "Scans now count as Late" : `Present until ${localTime(qr.late_at)}`}
        </p>
      )}
      {/* Soft glass card in the colours of the sign-in pages. */}
      <div className="mb-3 w-full max-w-[max(11rem,calc(100svh-24rem))] rounded-[28px] bg-[radial-gradient(at_0_0,#f7ead0,transparent_55%),radial-gradient(at_100%_0,#cfdaf8,transparent_60%),radial-gradient(at_100%_100%,#f3e4c4,transparent_50%)] bg-[#eaf0fc] p-2.5 shadow-[0_30px_60px_-24px_rgb(20_34_79/0.45),0_0_0_1px_rgb(20_34_79/0.06)] sm:mb-5 sm:mt-4 sm:rounded-[36px] sm:p-5 lg:max-w-[min(calc(100vh-19rem),640px)]">
        <div className="aspect-square rounded-[20px] bg-white p-2 shadow-[0_14px_34px_-14px_rgb(20_34_79/0.35)] sm:rounded-[26px] sm:p-4">
          {url ? (
            <StyledQr value={url} label="Attendance QR code" className={cn("size-full transition-opacity", problem && "opacity-20")} />
          ) : (
            <div className="size-full animate-pulse rounded-xl bg-[#f5f5f5]" />
          )}
        </div>
        {/* Left out on a short phone, where the code needs the height. */}
        <div className="pb-1 pt-3 leading-snug text-[#14224f] max-sm:short:hidden">
          <p className="text-base font-bold sm:text-lg">Scan to check in</p>
          <p lang="km" className="text-sm leading-[1.7]">ស្កេនដើម្បីស្រង់វត្តមាន</p>
        </div>
      </div>
      {problem ? (
        <p className="text-sm font-medium text-[#dc2626]">{problem}</p>
      ) : (
        <div className="flex w-full max-w-xs items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-[#e5e5e5]">
            <div className="h-full rounded-full bg-[#10b981] transition-[width] duration-1000 ease-linear" style={{ width: `${(left / 30) * 100}%` }} />
          </div>
          <span className="w-16 text-right text-xs tabular-nums text-[#737373]">new in {left}s</span>
        </div>
      )}
      <Button
        variant="ghost"
        size="sm"
        leftIcon={Maximize2}
        className="mt-3 text-[#525252]"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : panel.current?.requestFullscreen())}
      >
        Full screen
      </Button>
    </div>
  );
}

function StudentList({ data, canUpdate, onChanged }: { data: SessionDetail; canUpdate: boolean; onChanged: (d: SessionDetail) => void }) {
  const toast = useToast();
  const { can } = useAuth();
  const office = can("attendance.create");
  const mark = useAsyncAction((student: SessionStudent, status: AttendanceStatus, period: number | null) => attendanceApi.mark(data.id, student.student_id, status, period), {
    onSuccess: onChanged,
    onError: (e) => toast.error("Could not change the mark", { description: getErrorMessage(e) }),
  });
  const rescan = useAsyncAction((student: SessionStudent, allow: boolean) => attendanceApi.rescan(data.id, student.student_id, allow), {
    onSuccess: onChanged,
    onError: (e) => toast.error("Could not change it", { description: getErrorMessage(e) }),
  });
  const [search, setSearch] = useState("");
  const [newOnly, setNewOnly] = useState(false);
  const newCount = data.students.filter((s) => s.new_browser.length).length;
  const onlyNew = newOnly && newCount > 0;
  // Alphabetical as the server sends them: nobody moves when they scan, only the colour changes.
  const rows = data.students.filter((s) => matches(s, search) && (!onlyNew || s.new_browser.length > 0));

  return (
    <>
      <div className="border-b border-border px-4 py-3">
        <SearchInput label="Find a student" placeholder="Find a name or ID…" debounceMs={120} onSearch={setSearch} />
        {newCount > 0 && (
          <div className="mt-2.5 flex flex-wrap items-center gap-x-3 gap-y-1.5">
            <Button size="sm" variant={onlyNew ? "primary" : "outline"} leftIcon={Smartphone} aria-pressed={onlyNew} onClick={() => setNewOnly((v) => !v)}>
              New browser ({newCount})
            </Button>
            <p className="min-w-48 flex-1 text-xs text-fg-muted max-sm:hidden">First scan of this ID from this browser. Normal the first time; later, check that the student is in the room.</p>
          </div>
        )}
      </div>
      {!rows.length && <NoMatch />}
      <ul className="divide-y divide-border">
        {rows.map((s) => (
          <li key={s.student_id} className={cn("flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center", rowTint(s.status, office && s.see_office))}>
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <p className="min-w-0 text-sm font-medium">
                  {s.name_kh && <span lang="km">{s.name_kh}</span>}
                  {s.name_kh && s.name_en && " · "}
                  {s.name_en}
                </p>
                {s.new_browser.length > 0 && <Badge tone="warning">New browser{data.periods > 1 ? ` · Session ${s.new_browser.join(", ")}` : ""}</Badge>}
                {s.see_office && <UnpaidBadge />}
                {isBlocked(s) && <Badge tone="danger">Blocked: {s.block === "other_id" ? "another ID's phone" : "new phone"}</Badge>}
                {s.can_rescan && <Badge tone="info">Can scan now</Badge>}
                {s.other_phone_periods.length > 0 && <Badge tone="warning">Used another student&apos;s phone{data.periods > 1 ? ` · Session ${s.other_phone_periods.join(", ")}` : ""}</Badge>}
              </div>
              <p className="text-xs text-fg-muted">
                {[s.gender?.charAt(0).toUpperCase(), s.student_code, s.major].filter(Boolean).join(" · ")}
                {s.source === "scan" && s.scanned_at && ` · scanned ${localTime(s.scanned_at)}`}
                {s.source === "manual" && s.changed_by && ` · set by ${s.changed_by}`}
                {s.source === "closed" && " · no scan"}
              </p>
              {s.admin_note && <p className="text-xs text-info">Office: {s.admin_note}</p>}
            </div>
            <div className="flex flex-wrap items-center gap-3 max-sm:gap-2">
              {canUpdate && data.is_open && (office || !s.see_office) && (
                <Button
                  size="sm"
                  variant={isBlocked(s) ? "primary" : "outline"}
                  leftIcon={s.can_rescan ? Lock : LockOpen}
                  disabled={rescan.pending}
                  onClick={() => void rescan.run(s, !s.can_rescan)}
                  aria-label={`${s.can_rescan ? "Cancel" : "Enable scan"}: ${s.name_en || s.name_kh}`}
                >
                  {s.can_rescan ? "Cancel" : "Enable scan"}
                </Button>
              )}
              {data.periods > 1 ? (
                s.marks.map((m, p) => (
                  // A line between the sessions; while the QR code is up, a lecturer edits the chosen one only.
                  <div key={p} className={cn("flex items-center gap-1.5 max-sm:flex-1", p > 0 && "border-l-2 border-border-strong pl-3 max-sm:pl-2", data.is_open && !office && p + 1 !== data.period && "opacity-40")}>
                    <span className="text-xs font-semibold tabular-nums text-fg-muted" title={`Session ${p + 1}`}>{p + 1}</span>
                    <StatusPicker size="sm" value={m} disabled={!canUpdate || mark.pending || (!office && (s.see_office || (data.is_open && p + 1 !== data.period)))} onPick={(status) => mark.run(s, status, p + 1)} />
                    {s.blocked?.includes(p + 1) && <BlockedScan />}
                  </div>
                ))
              ) : (
                <div className="flex items-center gap-1.5 max-sm:w-full">
                  <StatusPicker size="sm" value={s.status} disabled={!canUpdate || mark.pending || (s.see_office && !office)} onPick={(status) => mark.run(s, status, null)} />
                  {!!s.blocked?.length && <BlockedScan />}
                </div>
              )}
            </div>
          </li>
        ))}
      </ul>
    </>
  );
}

/** Empty marks of a closed day (marked by hand, or session 2 never started): fill them all at once. */
function MarkRest({ data, onChanged }: { data: SessionDetail; onChanged: (d: SessionDetail) => void }) {
  const toast = useToast();
  const rest = useAsyncAction((status: AttendanceStatus, period: number) => attendanceApi.markRest(data.id, status, period), {
    onSuccess: onChanged,
    onError: (e) => toast.error("Could not save the marks", { description: getErrorMessage(e) }),
  });
  const empty = Array.from({ length: data.periods }, (_, p) => ({ period: p + 1, count: data.students.filter((s) => !s.see_office && s.marks[p] === null).length })).filter((x) => x.count > 0);
  if (!empty.length) return null;
  return (
    <Callout tone="warning" title="Some marks are still empty">
      <p>Mark the absent or late students in the list first, then give everyone else the same mark:</p>
      {empty.map(({ period, count }) => (
        <div key={period} className="mt-2.5 flex flex-wrap items-center gap-2">
          <span className="min-w-36 font-medium">
            {data.periods > 1 ? `Session ${period}: ` : ""}
            {count} empty
          </span>
          <Button size="sm" disabled={rest.pending} onClick={() => void rest.run("present", period)}>
            All Present
          </Button>
          <Button size="sm" variant="outline" disabled={rest.pending} onClick={() => void rest.run("unexcused", period)}>
            All Unexcused
          </Button>
        </div>
      ))}
    </Callout>
  );
}
