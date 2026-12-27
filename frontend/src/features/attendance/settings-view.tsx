"use client";

import { useState } from "react";
import { Search, Smartphone, Unlink, UserCheck } from "@/components/icons";
import { Button, Card, ConfirmationDialog, EmptyState, ErrorState, Input, PageSkeleton, useToast } from "@/components/ui";
import { useAsyncAction } from "@/hooks/use-async-action";
import { useRequest } from "@/hooks/use-request";
import { getErrorMessage } from "@/lib/api/errors";
import { StudentAccounts } from "@/features/calendar/student-accounts";
import { ChoiceSelect } from "@/features/students/shared";
import { attendanceApi, type AttendanceSettings } from "./api";
import { AttendanceShell } from "./shell";

export function AttendanceSettingsView() {
  const request = useRequest((signal) => attendanceApi.settings(signal), "attendance-settings");
  const [fresh, setFresh] = useState<AttendanceSettings | null>(null);
  const data = fresh ?? request.data;

  if (request.error && !data) return <AttendanceShell><ErrorState error={request.error} onRetry={request.refetch} /></AttendanceShell>;
  if (!data) return <PageSkeleton />;
  const linkable = data.lecturers.filter((l) => !l.own_account);

  return (
    <AttendanceShell description="Locked student sign-ins, staff who also teach, and which phone each student uses. Semester dates are in the Academic Calendar.">
      <div className="space-y-5">
        <StudentAccounts />

        <Card title="Staff who also teach" description="Only for a lecturer who already has a staff account: link it here and it shows only their own classes. Everyone else signs in with their lecturer ID (Lecturers tab).">
          {linkable.length === 0 ? (
            <EmptyState compact icon={UserCheck} title="Nothing to link" description="Every lecturer has their own sign-in." />
          ) : (
            <div className="divide-y divide-border">
              {linkable.map((l) => (
                <LecturerRow key={l.id} lecturer={l} users={data.users} onSaved={setFresh} />
              ))}
            </div>
          )}
        </Card>

        <PhoneLink />
      </div>
    </AttendanceShell>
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
        emptyLabel="— No staff account —"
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
    <Card title="Student phones" description="One phone, one student ID: an ID can scan from one phone only, and a phone works for one ID only. Unlink here when a student changes or loses their phone; the next phone they sign in on is linked instead.">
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
        description="The old phone can no longer scan for this ID, and is free for another student ID. The student signs in again on their new phone."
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
