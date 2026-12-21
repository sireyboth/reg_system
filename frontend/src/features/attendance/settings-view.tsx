"use client";

import { useState, type FormEvent } from "react";
import Link from "next/link";
import { ChevronLeft, MapPin, Search, Smartphone, Unlink, UserCheck } from "@/components/icons";
import { Badge, Button, Card, ConfirmationDialog, EmptyState, ErrorState, Input, PageContainer, PageHeader, PageSkeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { ChoiceSelect } from "@/features/students/shared";
import { attendanceApi, type AttendanceSettings } from "./api";

export function AttendanceSettingsView() {
  const request = useRequest((signal) => attendanceApi.settings(signal), "attendance-settings");
  const [fresh, setFresh] = useState<AttendanceSettings | null>(null);
  const data = fresh ?? request.data;

  if (request.error && !data) return <PageContainer><ErrorState error={request.error} onRetry={request.refetch} /></PageContainer>;
  if (!data) return <PageSkeleton />;

  return (
    <PageContainer>
      <Link href="/attendance" className="mb-3 inline-flex items-center gap-1 text-sm text-fg-muted hover:text-fg">
        <ChevronLeft className="size-4" />
        Class Attendance
      </Link>
      <PageHeader title="Attendance Settings" description="Where each campus is, which login belongs to which lecturer, and which phone each student uses." />

      <div className="space-y-5">
        <Card title="Campus locations" description={`A scan counts only from inside this circle. Stand in the middle of the campus and press “Use my location”. Default radius ${data.default_radius_m} m.`}>
          <div className="divide-y divide-border">
            {data.campuses.map((c) => (
              <CampusRow key={c.id} campus={c} defaultRadius={data.default_radius_m} onSaved={setFresh} />
            ))}
          </div>
        </Card>

        <Card title="Lecturer logins" description="Link a lecturer to a user account. That user then sees only the classes of this lecturer. Give the user the Lecturer role.">
          {data.lecturers.length === 0 ? (
            <EmptyState compact icon={UserCheck} title="No lecturers yet" description="Add lecturers in Exam Setup → Lecturers." />
          ) : (
            <div className="divide-y divide-border">
              {data.lecturers.map((l) => (
                <LecturerRow key={l.id} lecturer={l} users={data.users} onSaved={setFresh} />
              ))}
            </div>
          )}
        </Card>

        <PhoneLink />
      </div>
    </PageContainer>
  );
}

function CampusRow({ campus, defaultRadius, onSaved }: { campus: AttendanceSettings["campuses"][number]; defaultRadius: number; onSaved: (d: AttendanceSettings) => void }) {
  const toast = useToast();
  const [lat, setLat] = useState(campus.latitude?.toString() ?? "");
  const [lng, setLng] = useState(campus.longitude?.toString() ?? "");
  const [radius, setRadius] = useState(campus.radius_m?.toString() ?? "");
  const [locating, setLocating] = useState(false);
  const save = useAsyncAction(
    () => attendanceApi.saveCampus(campus.id, { latitude: lat ? Number(lat) : null, longitude: lng ? Number(lng) : null, radius_m: radius ? Number(radius) : null }),
    {
      onSuccess: (d) => {
        toast.success("Location saved", { description: campus.label });
        onSaved(d);
      },
      onError: (e) => toast.error("Could not save", { description: getErrorMessage(e) }),
    },
  );

  const locate = () => {
    if (!navigator.geolocation) return toast.error("This browser cannot read the location");
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setLocating(false);
        setLat(p.coords.latitude.toFixed(7));
        setLng(p.coords.longitude.toFixed(7));
        toast.info(`Location read (±${Math.round(p.coords.accuracy)} m)`, { description: "Press Save to keep it." });
      },
      (e) => {
        setLocating(false);
        toast.error("Could not read the location", { description: e.message });
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    save.run();
  };
  const set = campus.latitude !== null && campus.longitude !== null;

  return (
    <form onSubmit={submit} className="grid gap-3 py-4 first:pt-0 last:pb-0 md:grid-cols-[minmax(0,1fr)_9rem_9rem_7rem_auto] md:items-end">
      <div className="min-w-0">
        <p className="font-medium">{campus.label}</p>
        {set ? (
          <a className="text-xs text-primary hover:underline" target="_blank" rel="noreferrer" href={`https://www.google.com/maps?q=${campus.latitude},${campus.longitude}`}>
            Open on the map
          </a>
        ) : (
          <Badge tone="warning">Not set: students of this campus cannot scan</Badge>
        )}
      </div>
      <Input id={`lat-${campus.id}`} label="Latitude" inputMode="decimal" value={lat} onChange={(e) => setLat(e.target.value)} />
      <Input id={`lng-${campus.id}`} label="Longitude" inputMode="decimal" value={lng} onChange={(e) => setLng(e.target.value)} />
      <Input id={`radius-${campus.id}`} label="Radius (m)" type="number" min={20} max={2000} placeholder={String(defaultRadius)} value={radius} onChange={(e) => setRadius(e.target.value)} />
      <div className="flex gap-2">
        <Button type="button" variant="outline" leftIcon={MapPin} loading={locating} onClick={locate}>
          Use my location
        </Button>
        <Button type="submit" loading={save.pending}>
          Save
        </Button>
      </div>
    </form>
  );
}

function LecturerRow({
  lecturer,
  users,
  onSaved,
}: {
  lecturer: AttendanceSettings["lecturers"][number];
  users: AttendanceSettings["users"];
  onSaved: (d: AttendanceSettings) => void;
}) {
  const toast = useToast();
  const link = useAsyncAction((userId: number | null) => attendanceApi.linkLecturer(lecturer.id, userId), {
    onSuccess: (d) => {
      toast.success("Saved", { description: lecturer.name });
      onSaved(d);
    },
    onError: (e) => toast.error("Could not link", { description: getErrorMessage(e) }),
  });
  return (
    <div className="grid gap-2 py-3 first:pt-0 last:pb-0 sm:grid-cols-[minmax(0,1fr)_minmax(0,22rem)] sm:items-center">
      <div className="min-w-0">
        <p className="font-medium">{lecturer.name}</p>
        <p className="text-xs text-fg-muted">
          {lecturer.code}
          {lecturer.name_kh ? ` · ${lecturer.name_kh}` : ""}
        </p>
      </div>
      <ChoiceSelect
        aria-label={`Login of ${lecturer.name}`}
        emptyLabel="— No login —"
        value={lecturer.user_id ? String(lecturer.user_id) : ""}
        onChange={(v) => link.run(v ? Number(v) : null)}
        disabled={link.pending}
        options={users.map((u) => ({ value: String(u.id), label: u.label }))}
      />
    </div>
  );
}

/** One phone per student: look up which phone holds an ID, and free it when the student changes phone. */
function PhoneLink() {
  const toast = useToast();
  const [code, setCode] = useState("");
  const [result, setResult] = useState<{ code: string; device: Awaited<ReturnType<typeof attendanceApi.device>> } | null>(null);
  const [unlinking, setUnlinking] = useState(false);
  const find = useAsyncAction((c: string) => attendanceApi.device(c), {
    onSuccess: (device) => setResult({ code: code.trim(), device }),
    onError: (e) => toast.error("Could not look up", { description: getErrorMessage(e) }),
  });
  const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }) : "never");

  return (
    <Card title="Student phones" description="Each student ID can scan from one phone only. When a student changes or loses their phone, unlink it here; the next phone they sign in on is linked instead.">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (code.trim()) find.run(code.trim());
        }}
        className="flex max-w-md items-end gap-2"
      >
        <Input id="phone-code" label="Student ID" value={code} onChange={(e) => setCode(e.target.value)} containerClassName="flex-1" />
        <Button type="submit" variant="outline" leftIcon={Search} loading={find.pending} disabled={!code.trim()}>
          Look up
        </Button>
      </form>

      {result && (
        <div className="mt-4 flex flex-col gap-3 rounded-xl border border-border p-4 sm:flex-row sm:items-center">
          <Smartphone className="size-5 text-fg-muted" />
          {result.device ? (
            <>
              <div className="min-w-0 flex-1 text-sm">
                <p className="font-medium">
                  {result.device.student_code} is linked to {result.device.device_label || "a phone"}
                </p>
                <p className="text-xs text-fg-muted">
                  Linked {when(result.device.linked_at)} · last scan {when(result.device.last_used_at)}
                </p>
              </div>
              <Button variant="outline" leftIcon={Unlink} onClick={() => setUnlinking(true)}>
                Unlink phone
              </Button>
            </>
          ) : (
            <p className="text-sm text-fg-muted">{result.code} has no phone linked yet. The first phone they sign in on will be linked.</p>
          )}
        </div>
      )}

      <ConfirmationDialog
        open={unlinking}
        onClose={() => setUnlinking(false)}
        tone="danger"
        title="Unlink this phone?"
        description="The old phone can no longer scan for this ID. The student signs in again on their new phone."
        confirmLabel="Unlink"
        onConfirm={async () => {
          if (!result) return;
          await attendanceApi.unlinkDevice(result.code);
          toast.success("Phone unlinked", { description: result.code });
          setResult({ ...result, device: null });
        }}
      />
    </Card>
  );
}
