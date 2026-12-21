"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { ChevronLeft, Clock, Lock, Maximize2, QrCode, Users } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, ErrorState, PageContainer, PageSkeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { cn } from "@/lib/cn";
import { useAuth } from "@/providers/auth-provider";
import { Callout, StatCard } from "@/features/exams/ui";
import { attendanceApi, type AttendanceStatus, type SessionDetail, type SessionStudent } from "./api";
import { MarkKey, StatusPicker, classLine } from "./ui";

/** How often the open session's list is refreshed, so scans appear while the QR is on screen. */
const LIVE_EVERY_MS = 4000;
/** The QR changes every 30 s on the server; asking every 5 s keeps the screen at most 5 s behind. */
const QR_EVERY_MS = 5000;

const time = (iso: string | null) =>
  iso ? new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Asia/Phnom_Penh" }).format(new Date(iso)) : "";

export function AttendanceSessionView({ id }: { id: number }) {
  const toast = useToast();
  const { can } = useAuth();
  const canUpdate = can("attendance.update");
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

  // Live list while the session is open, so scans appear while the QR is on screen.
  const isOpen = data?.is_open ?? false;
  useEffect(() => {
    if (!isOpen) return;
    const timer = setInterval(() => document.visibilityState === "visible" && refetch(), LIVE_EVERY_MS);
    return () => clearInterval(timer);
  }, [isOpen, refetch]);

  const reopen = useAsyncAction(() => attendanceApi.openToday(data!.class.id), {
    onSuccess: changed,
    onError: (e) => toast.error("Could not reopen", { description: getErrorMessage(e) }),
  });

  if (request.error && !data) return <PageContainer><ErrorState error={request.error} onRetry={request.refetch} /></PageContainer>;
  if (!data) return <PageSkeleton />;

  const t = data.totals;
  const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Phnom_Penh" }).format(new Date());

  return (
    <PageContainer>
      <Link href={`/attendance/classes/${data.class.id}`} className="mb-3 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
        <ChevronLeft className="size-4" />
        {data.class.subject}
      </Link>

      <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <div className="mb-2 flex flex-wrap items-center gap-2">
            {data.is_open ? <Badge tone="success" dot>Open</Badge> : <Badge tone="neutral">Closed</Badge>}
            <Badge tone="primary">{classLine(data.class)}</Badge>
          </div>
          <h1 className="text-[26px] font-semibold leading-tight tracking-tight">{data.class.subject}</h1>
          <p className="mt-1 flex flex-wrap items-center gap-x-3 text-sm text-fg-muted">
            <span>{data.date}</span>
            <span className="inline-flex items-center gap-1">
              <Clock className="size-3.5" />
              {time(data.starts_at)}–{time(data.ends_at)} · late after {time(data.late_at)}
            </span>
            {data.class.room && <span>Room {data.class.room}</span>}
          </p>
        </div>
        {canUpdate &&
          (data.is_open ? (
            <Button variant="outline" leftIcon={Lock} onClick={() => setClosing(true)}>
              Close session
            </Button>
          ) : (
            data.date === today && (
              <Button leftIcon={QrCode} loading={reopen.pending} onClick={() => reopen.run()}>
                Reopen and show QR
              </Button>
            )
          ))}
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,420px)_minmax(0,1fr)]">
        <div className="space-y-4">
          {data.is_open && canUpdate ? (
            <QrPanel sessionId={id} subject={data.class.subject} />
          ) : (
            <Callout tone="info" icon={Lock} title={data.is_open ? "Session is open" : "Session closed"}>
              {data.is_open
                ? "Only staff who can mark attendance see the QR code."
                : "Students who never scanned were marked U (unexcused). You can still change any mark below."}
            </Callout>
          )}
          <div className="grid grid-cols-2 gap-3">
            <StatCard icon={Users} tone="green" label="Present" value={t.present} of={t.students} />
            <StatCard icon={Clock} tone="blue" label="Late" value={t.late} of={t.students} />
            <StatCard icon={Users} tone="orange" label="Excused" value={t.excused} />
            <StatCard icon={Users} tone="rose" label={data.is_open ? "Not scanned yet" : "Unexcused"} value={data.is_open ? t.not_scanned : t.unexcused} />
          </div>
        </div>

        <Card flush title="Students" description={data.periods > 1 ? `${data.periods} periods: one scan marks every period; change one period if a student left early.` : "Scans appear here as they arrive. Pick a letter to change a mark."}>
          <StudentList data={data} canUpdate={canUpdate} onChanged={changed} />
          <div className="border-t border-border px-4 py-3">
            <MarkKey />
          </div>
        </Card>
      </div>

      <ConfirmationDialog
        open={closing}
        onClose={() => setClosing(false)}
        title="Close this session?"
        description={`The QR code stops working. ${t.not_scanned} student${t.not_scanned === 1 ? "" : "s"} who did not scan will be marked U (unexcused). You can still change marks afterwards.`}
        confirmLabel="Close session"
        onConfirm={async () => {
          changed(await attendanceApi.close(id));
          toast.success("Session closed");
        }}
      />
    </PageContainer>
  );
}

/** The rotating QR, large enough to scan from the back of the room; full screen for a projector. */
function QrPanel({ sessionId, subject }: { sessionId: number; subject: string }) {
  const panel = useRef<HTMLDivElement>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [expires, setExpires] = useState<number>(0);
  const [image, setImage] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let alive = true;
    const controller = new AbortController();
    const load = () =>
      attendanceApi
        .qr(sessionId, controller.signal)
        .then((qr) => {
          if (!alive) return;
          setProblem(null);
          setUrl(qr.url);
          setExpires(new Date(qr.expires_at).getTime());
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
  }, [sessionId]);

  useEffect(() => {
    if (!url) return;
    let cancelled = false;
    QRCode.toDataURL(url, { margin: 1, width: 720, errorCorrectionLevel: "M" }).then((data) => !cancelled && setImage(data));
    return () => {
      cancelled = true;
    };
  }, [url]);

  const left = Math.max(0, Math.ceil((expires - now) / 1000));

  return (
    <div ref={panel} className="flex flex-col items-center rounded-2xl border border-border bg-white p-5 text-center text-neutral-900 [&:fullscreen]:justify-center">
      <p className="text-sm font-semibold">{subject}</p>
      <p className="text-xs text-neutral-500">Scan with your phone camera · ស្កេនដោយកាមេរ៉ាទូរស័ព្ទ</p>
      <div className="relative my-4 aspect-square w-full max-w-[min(80vh,640px)]">
        {image ? (
          // eslint-disable-next-line @next/next/no-img-element -- a data: URL drawn in the browser
          <img src={image} alt="Attendance QR code" className={cn("size-full transition-opacity", problem && "opacity-20")} />
        ) : (
          <div className="size-full animate-pulse rounded-xl bg-neutral-100" />
        )}
      </div>
      {problem ? (
        <p className="text-sm font-medium text-red-600">{problem}</p>
      ) : (
        <div className="flex w-full max-w-xs items-center gap-3">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-neutral-200">
            <div className="h-full rounded-full bg-emerald-500 transition-[width] duration-1000 ease-linear" style={{ width: `${(left / 30) * 100}%` }} />
          </div>
          <span className="w-16 text-right text-xs tabular-nums text-neutral-500">new in {left}s</span>
        </div>
      )}
      <Button
        variant="ghost"
        size="sm"
        leftIcon={Maximize2}
        className="mt-3 text-neutral-600"
        onClick={() => (document.fullscreenElement ? document.exitFullscreen() : panel.current?.requestFullscreen())}
      >
        Full screen
      </Button>
    </div>
  );
}

function StudentList({ data, canUpdate, onChanged }: { data: SessionDetail; canUpdate: boolean; onChanged: (d: SessionDetail) => void }) {
  const toast = useToast();
  const mark = useAsyncAction((student: SessionStudent, status: AttendanceStatus, period: number | null) => attendanceApi.mark(data.id, student.student_id, status, period), {
    onSuccess: onChanged,
    onError: (e) => toast.error("Could not change the mark", { description: getErrorMessage(e) }),
  });
  // Not scanned first while the session is open, so the lecturer sees who is missing.
  const rows = data.is_open ? [...data.students].sort((a, b) => Number(a.status !== null) - Number(b.status !== null)) : data.students;

  return (
    <ul className="divide-y divide-border">
      {rows.map((s) => (
        <li key={s.student_id} className="flex flex-col gap-2 px-4 py-2.5 sm:flex-row sm:items-center">
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium">{s.name_en || s.name_kh}</p>
            <p className="text-xs text-fg-muted">
              {s.student_code}
              {s.source === "scan" && s.scanned_at && ` · scanned ${time(s.scanned_at)}${s.distance_m !== null ? ` · ${s.distance_m} m` : ""}`}
              {s.source === "manual" && s.changed_by && ` · set by ${s.changed_by}`}
              {s.source === "closed" && " · no scan"}
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            {data.periods > 1 ? (
              s.marks.map((m, p) => (
                <div key={p} className="flex items-center gap-1.5">
                  <span className="text-[10px] font-semibold uppercase text-fg-muted">P{p + 1}</span>
                  <StatusPicker size="sm" value={m} disabled={!canUpdate || mark.pending} onPick={(status) => mark.run(s, status, p + 1)} />
                </div>
              ))
            ) : (
              <StatusPicker size="sm" value={s.status} disabled={!canUpdate || mark.pending} onPick={(status) => mark.run(s, status, null)} />
            )}
          </div>
        </li>
      ))}
    </ul>
  );
}
